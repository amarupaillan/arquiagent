import { afterEach, describe, expect, it, vi } from "vitest";

import { createSharedCosts } from "../../lib/costs/shared";
import { firecrawl, type Web, WebError } from "../../lib/library/firecrawl";
import { findProducts, queryOf } from "../../lib/library/finder";

afterEach(() => vi.restoreAllMocks());

const web = (over: Partial<Web> = {}): Web => ({
  search: async () => [
    { url: "https://otra.com/horno", title: "Horno Otra" },
    { url: "https://www.unox.com/horno", title: "Horno | Unox" },
    { url: "https://www.cgtrader.com/horno", title: "Horno" },
    { url: "http://127.0.0.1/horno", title: "Horno" },
    { url: "https://www.unox.com/horno", title: "Repetido" },
  ],
  read: async () => ({
    title: "Horno | Unox",
    markdown: "Width 750 mm Depth 783 mm Height 843 mm",
    image: null,
    url: null,
  }),
  pages: async () => [],
  ...over,
});
const deps = (over: object = {}) => ({
  web: web(),
  haven: async () => [],
  allowed: new Set(["unox.com"]),
  ...over,
});

describe("buscador", () => {
  it("lee solo los sitios permitidos y muestra los demás sin abrirlos", async () => {
    const read = vi.fn(web().read);
    const { candidates, internet } = await findProducts(
      "horno combi",
      deps({ web: web({ read }) }),
    );
    expect(internet).toBe("ok");
    expect(candidates.map(({ site, state }) => [site, state])).toEqual([
      ["unox.com", "read"],
      ["otra.com", "blocked"],
    ]);
    expect(candidates[0]).toMatchObject({
      category: "horno combi",
      dims: { w: 750, d: 783, h: 843 },
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("sin clave, con el tope usado o si falla, sigue con lo demás y lo dice", async () => {
    const chair = { title: "Silla" };
    const haven = async () => [chair] as never;
    expect(await findProducts("silla", deps({ web: null, haven }))).toEqual({
      candidates: [chair],
      internet: "not_connected",
      polyhaven: "ok",
      suppliers: [],
    });
    const search = async () => {
      throw new WebError("limit");
    };
    expect((await findProducts("silla", deps({ web: web({ search }), haven }))).internet).toBe(
      "limit",
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = async () => {
      throw new Error("caído");
    };
    expect((await findProducts("silla", deps({ haven: broken }))).polyhaven).toBe("failed");
  });

  it("una página que no abre queda como fallida", async () => {
    const read = async () => {
      throw new WebError("failed");
    };
    const { candidates } = await findProducts("horno", deps({ web: web({ read }) }));
    expect(candidates.map((item) => item.state).sort()).toEqual(["blocked", "failed"]);
  });

  it("si el sitio manda a otro que nadie permitió, no se usa", async () => {
    const read = async () => ({ ...(await web().read("")), url: "https://espia.com/x" });
    const { candidates } = await findProducts("horno", deps({ web: web({ read }) }));
    expect(candidates.find((item) => item.site === "unox.com")).toMatchObject({
      state: "failed",
      dims: null,
    });
  });

  it("de una foto arma la búsqueda", () => {
    expect(queryOf({ what: "horno combi", brand: "Unox", model: null })).toBe("horno combi Unox");
  });
});

describe("Firecrawl", () => {
  const env = { FIRECRAWL_API_KEY: "clave", FIRECRAWL_USD_PER_CREDIT: "0.01" };
  const reply = (body: unknown, status = 200) =>
    vi.fn(async () => Response.json(body, { status })) as unknown as typeof fetch;

  it("sin clave no existe", () => {
    expect(firecrawl("o", {})).toBeNull();
    expect(firecrawl("o", { FIRECRAWL_API_KEY: " " })).toBeNull();
  });

  it("anota lo que gastó", async () => {
    const costs = createSharedCosts();
    const send = reply({ data: { web: [{ url: "https://a.com", title: null }] }, creditsUsed: 1 });
    const client = firecrawl("o", env, { fetch: send, costs })!;
    expect(await client.search("horno")).toEqual([{ url: "https://a.com", title: "" }]);
    expect(await costs.spentToday("o")).toBeCloseTo(0.01);
    expect(costs.reserved("o")).toBe(0);
  });

  it("con el tope usado no sale", async () => {
    const send = reply({});
    const client = firecrawl(
      "o",
      { ...env, AI_DAILY_LIMIT_USD: "0.001" },
      { fetch: send, costs: createSharedCosts() },
    )!;
    await expect(client.search("horno")).rejects.toMatchObject({ reason: "limit" });
    expect(send).not.toHaveBeenCalled();
  });

  it("un rechazo no se cobra; una respuesta que no se entiende, sí", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const costs = createSharedCosts();
    const refused = firecrawl("o", env, { fetch: reply({}, 402), costs })!;
    await expect(refused.search("horno")).rejects.toMatchObject({ reason: "failed" });
    expect(await costs.spentToday("o")).toBe(0);
    const odd = firecrawl("o", env, { fetch: reply({ nada: 1 }), costs })!;
    await expect(odd.read("https://a.com")).rejects.toMatchObject({ reason: "failed" });
    expect(await costs.spentToday("o")).toBeCloseTo(0.02);
    expect(JSON.stringify(log.mock.calls)).not.toContain("clave");
  });

  it("lee título, foto y texto", async () => {
    const send = reply({
      data: {
        markdown: "x",
        metadata: { title: ["A", "B"], ogImage: "https://a.com/f.jpg", creditsUsed: 1 },
      },
    });
    const client = firecrawl("o", env, { fetch: send, costs: createSharedCosts() })!;
    expect(await client.read("https://a.com")).toEqual({
      title: "A",
      markdown: "x",
      image: "https://a.com/f.jpg",
      url: null,
    });
    const gone = reply({ data: { markdown: "x", metadata: { title: "404", statusCode: 404 } } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const lost = firecrawl("o", env, { fetch: gone, costs: createSharedCosts() })!;
    await expect(lost.read("https://a.com")).rejects.toMatchObject({ reason: "failed" });
  });
});
