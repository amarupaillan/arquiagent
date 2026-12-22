import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { createSharedCosts } from "../../lib/costs/shared";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../lib/demo/store";
import { demoWeb } from "../../lib/library/demo";
import { readDims } from "../../lib/library/dims";
import { firecrawl, type Web, WebError, type WebResult } from "../../lib/library/firecrawl";
import { findAtSuppliers } from "../../lib/library/finder";
import { readPage } from "../../lib/library/page";
import { type Outside, saveOption, readOption, searchProducts } from "../../lib/library/store";
import {
  addSupplier,
  listSuppliers,
  MAX_SUPPLIERS,
  removeSupplier,
  suggestedFor,
  whichSupplier,
} from "../../lib/library/supplier-store";
import { pagesOf, readAsk, siteIn, SUGGESTED, wantedOf } from "../../lib/library/suppliers";
import { tellFinder } from "../../lib/library/tell";
import type { Db } from "../../lib/plans/store";

const [TRUE, RATIONAL, UNOX] = SUGGESTED as [
  (typeof SUGGESTED)[number],
  (typeof SUGGESTED)[number],
  (typeof SUGGESTED)[number],
];

// Direcciones y títulos reales, vistos el 2026-12-22.
const REAL: Record<string, WebResult[]> = {
  "truemfg.com": [
    { url: "https://www.truemfg.com", title: "True Manufacturing" },
    {
      url: "https://www.truemfg.com/product/t-36-gc-hc",
      title: "T-36-GC-HC - True Manufacturing Co., Inc.",
      about:
        "True’s glass and plate chiller/frosters are designed with enduring quality and value.",
    },
    {
      url: "https://www.truemfg.com/product/tuc-27f-hc",
      title: "TUC-27F-HC - True Manufacturing Co., Inc.",
      about: "True’s undercounter units are designed with enduring quality",
    },
    {
      url: "https://www.truemfg.com/wp-content/uploads/2024/05/tuc_frz_ENGLISH.pdf",
      title: "UNDERCOUNTER",
    },
    { url: "https://www.truemfg.com/support/owners", title: "Undercounter support" },
  ],
  "unox.com": [
    {
      url: "https://www.unox.com/en_nz/ovens/combi/commercial-combi-ovens",
      title: "Commercial combi ovens",
    },
    {
      url: "https://www.unox.com/en_my/blog/best-commercial-combi-oven-buying-guide",
      title: "The best commercial combi oven buying guide",
    },
    {
      url: "https://www.unox.com/us_us/ovens/cheftop-mindmaps-plus-xevc-0711-gplm-ms",
      title: "CHEFTOP MIND.Maps™ PLUS-XEVC-0711-GPLM-MS | UNOX",
      about: "the intelligent combi oven that grills",
    },
    {
      url: "https://www.unox.com/en_gb/ovens/cheftop-mindmaps-plus-xevc-0711-gplm-ms",
      title: "CHEFTOP MIND.Maps™ PLUS-XEVC-0711-GPLM-MS | UNOX",
      about: "the intelligent combi oven that grills",
    },
    { url: "https://www.unox.com/en_ae/ovens/bakerlux-classic-xuna-04hs-madv", title: "" },
  ],
  "rational-online.com": [
    {
      url: "https://www.rational-online.com/en_in/icombi-pro/models",
      title: "iCombi Pro - Comparison of all models | RATIONAL",
    },
    {
      url: "https://www.rational-online.com/en_us/ivario-pro/models",
      title: "RATIONAL AG",
      about: "operate their combi oven by hand",
    },
    { url: "https://www.rational-online.com/en_us/icombi-pro/applications/baking", title: "Combi" },
  ],
};
const PAGE = {
  title: "XEVC-0711-GPLM-MS | Unox",
  markdown: "Width750 mm\n\nDepth783 mm\n\nHeight843 mm",
  image: null,
  url: null,
};
const web = (over: Partial<Web> = {}): Web => ({
  search: async () => [],
  pages: async (site) => REAL[site] ?? [],
  read: async () => PAGE,
  ...over,
});

describe("qué se busca", () => {
  it("dice en inglés lo que se pide en español, y un código va solo", () => {
    const words = (query: string) => wantedOf(query).tries.map((item) => item.words);
    expect(words("abatidores")).toEqual(["blast chiller", "abatidores"]);
    expect(wantedOf("abatidores")).toMatchObject({
      kind: { category: "abatidor", family: "equipment" },
    });
    expect(words("Hornos combi")[0]).toBe("combi oven");
    expect(words("mesón refrigerado")[0]).toBe("undercounter refrigerator");
    expect(words("horno unox xevc-0711-gplm")[0]).toBe("XEVC-0711-GPLM");
    expect(words("cortadora de fiambre")).toEqual(["cortadora de fiambre"]);
    for (const query of ["horno combi 380V", "horno combi de 20L", "horno combi GN1/1"]) {
      expect(words(query)[0]).toBe("combi oven");
    }
  });

  it("deja las fichas, una por equipo y no una por idioma", () => {
    const paths = (site: string, query: string) =>
      pagesOf(site, REAL[site] ?? [], wantedOf(query).tries.at(-1)!.must, 12).map(
        (item) => item.url.pathname,
      );
    expect(paths("unox.com", "horno combi")).toEqual([
      "/en_gb/ovens/cheftop-mindmaps-plus-xevc-0711-gplm-ms",
    ]);
    expect(paths("rational-online.com", "horno combi")).toEqual(["/en_in/icombi-pro/models"]);
    expect(paths("truemfg.com", "mesón refrigerado")).toEqual(["/product/tuc-27f-hc"]);
    // Un enfriador de vasos no es un abatidor.
    expect(paths("truemfg.com", "abatidor")).toEqual([]);
  });

  it("no acepta páginas de otro sitio", () => {
    const other = [{ url: "https://otra.com/product/combi-1", title: "Combi" }];
    expect(pagesOf("unox.com", other, /combi/, 5)).toEqual([]);
  });
});

describe("buscar en los proveedores", () => {
  it("dice cuáles no lo tienen", async () => {
    const pages = vi.fn(web().pages);
    const found = await findAtSuppliers("abatidores", SUGGESTED, web({ pages }));
    expect(found.candidates).toEqual([]);
    expect(found.internet).toBe("ok");
    expect(found.suppliers.map(({ name, state }) => [name, state])).toEqual([
      ["True", "nothing"],
      ["Rational", "nothing"],
      ["Unox", "nothing"],
    ]);
    // El sitio contestó y no era eso: no se paga otra consulta.
    expect(pages.mock.calls.filter(([site]) => site === "unox.com")).toEqual([
      ["unox.com", "blast chiller"],
    ]);
    // Uno chileno se busca primero en español.
    pages.mockClear();
    await findAtSuppliers("abatidores", [{ site: "marca.cl", name: "Marca" }], web({ pages }));
    expect(pages.mock.calls.map(([, words]) => words)).toEqual(["abatidores", "blast chiller"]);
  });

  it("un artículo que nombra el equipo no es un producto", async () => {
    const pages = async () => [
      {
        url: "https://www.unox.com/sv_se/den-mest-vagnen-i-v%C3%A4rlden",
        title: "Vagn",
        about: "blast chiller",
      },
    ];
    const read = async () => ({ ...PAGE, markdown: "Den mest kompakta vagnen" });
    const found = await findAtSuppliers("abatidor", [UNOX], web({ pages, read }));
    expect(found.candidates).toEqual([]);
    expect(found.suppliers[0]?.state).toBe("nothing");
  });

  it("Firecrawl: si pide esperar, espera y sigue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const busy = () => Response.json({ retry_after_seconds: 11 }, { status: 429 });
    const wait = vi.fn(async () => undefined);
    const send = vi.fn<() => Promise<Response>>(async () => busy());
    const client = () =>
      firecrawl(
        "o",
        { FIRECRAWL_API_KEY: "clave" },
        { fetch: send as unknown as typeof fetch, costs: createSharedCosts(), wait },
      )!;
    send.mockResolvedValueOnce(busy()).mockResolvedValueOnce(Response.json({ links: [] }));
    expect(await client().pages("unox.com", "x")).toEqual([]);
    expect((wait.mock.calls as unknown as number[][])[0]?.[0]).toBeGreaterThanOrEqual(11_000);
    // No espera para siempre.
    send.mockClear();
    await expect(client().pages("unox.com", "x")).rejects.toMatchObject({ reason: "failed" });
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("lee las primeras y deja las demás por abrir", async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      url: `https://www.unox.com/en_gb/ovens/combi-x${i}`,
      title: `Combi X${i}`,
    }));
    const { candidates } = await findAtSuppliers(
      "horno combi",
      [UNOX],
      web({ pages: async () => many }),
    );
    expect(candidates).toHaveLength(12);
    expect(candidates.map((item) => item.state)).toEqual([
      ...Array(2).fill("read"),
      ...Array(10).fill("found"),
    ]);
    expect(candidates[0]).toMatchObject({ category: "horno combi", brand: "Unox" });
  });

  it("si uno falla, los demás siguen, y sin saldo lo dice", async () => {
    const pages = async (site: string) => {
      if (site === "truemfg.com") throw new WebError("failed");
      return REAL[site] ?? [];
    };
    const found = await findAtSuppliers("horno combi", SUGGESTED, web({ pages }));
    expect(found.internet).toBe("ok");
    expect(found.suppliers.map((item) => item.state)).toEqual(["failed", "ok", "ok"]);
    const broke = async () => {
      throw new WebError("limit");
    };
    expect((await findAtSuppliers("x horno", SUGGESTED, web({ pages: broke }))).internet).toBe(
      "limit",
    );
    expect((await findAtSuppliers("horno", SUGGESTED, null)).internet).toBe("not_connected");
  });

  it("Firecrawl: pide las páginas de un sitio y anota un crédito", async () => {
    const costs = createSharedCosts();
    const send = vi.fn(async () => Response.json({ links: [{ url: "https://unox.com/a" }] }));
    const client = firecrawl(
      "o",
      { FIRECRAWL_API_KEY: "clave", FIRECRAWL_USD_PER_CREDIT: "0.01" },
      { fetch: send as unknown as typeof fetch, costs },
    )!;
    expect(await client.pages("unox.com", "combi oven")).toEqual([
      { url: "https://unox.com/a", title: "", about: "" },
    ]);
    expect((send.mock.calls as unknown[][])[0]?.[0]).toBe("https://api.firecrawl.dev/v2/map");
    expect(await costs.spentToday("o")).toBeCloseTo(0.01);
  });
});

describe("páginas de Rational", () => {
  const table = (name: string, sides: readonly [string, string, string]) =>
    `##### iCombi Pro 20-full size\n\n### Basic data\n\n|  | ${name} |  |\n| --- | --- | --- |\n| Capacity | 4 × half sheet pans |  |\n| Width | ${sides[0]} |  |\n| Depth | ${sides[1]} |  |\n| Height | ${sides[2]} |  |\n| Water inlet | GHT 3/4" |  |\n\n### Electric\n\n|  | ${name} |  |\n| --- | --- | --- |\n| Weight | 148 lb (67 kg) |  |\n`;
  const read = (title: string, markdown: string) =>
    readPage(
      new URL("https://www.rational-online.com/en_us/icombi-pro/models/"),
      { title, markdown, image: null, url: null },
      "",
    );

  it("lee pulgadas con milímetros, y pone el nombre del modelo medido", () => {
    expect(
      read(
        "iCombi Pro – Comparison of all models | RATIONAL",
        table("iCombi Pro XS", ['25 ⅞" (657 mm)', '24 ½" (623 mm)', '23 ⅜" (594 mm)']),
      ),
    ).toMatchObject({ title: "iCombi Pro XS", dims: { w: 657, d: 623, h: 594 } });
    expect(
      read(
        "iCombi Classic Models Comparison | RATIONAL",
        table("iCombi Classic 6-1/1", ["850 mm", "842 mm", "754 mm"]),
      ),
    ).toMatchObject({ title: "iCombi Classic 6-1/1", dims: { w: 850, d: 842, h: 754 } });
  });

  it("el título de una tabla no es el nombre del producto", () => {
    for (const head of ["Dimensions", "Value", "Imperial"]) {
      const { title } = read("XEVC-0711 | Unox", table(head, ["750 mm", "783 mm", "843 mm"]));
      expect(title).toBe("XEVC-0711");
    }
  });

  it("con dos medidas en una no elige", () => {
    // Página en inglés para India, tal como viene.
    const page = read(
      "iCombi Pro - Comparison of all models | RATIONAL",
      table("iCombi Pro XS 6-2/3", ["655 mm", "555 (621) mm", "567 (594) mm"]),
    );
    expect(page).toMatchObject({ title: "iCombi Pro XS 6-2/3", dims: null, dimsUnclear: true });
  });

  it("una medida entre paréntesis con su fracción", () => {
    expect(
      readDims('Width 29-1/2" (749 mm) Depth 30.5 in (775 mm) Height 33 3/16" (843 mm)').dims,
    ).toEqual({ w: 749, d: 775, h: 843 });
  });

  it("miles de números seguidos no la congelan", () => {
    const start = performance.now();
    readDims('25 ⅞" ('.repeat(20_000));
    read("x", "|  | A |  |\n| --- |\n".repeat(8000));
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe("páginas de True", () => {
  it("lee la segunda tabla y el Revit que viene con ícono", () => {
    const icon = "![Revit File](https://www.truemfg.com/wp-content/themes/a/icon.svg)";
    const markdown = [
      `[Spec Sheet ${icon}](https://www.truemfg.com/s/TUC-27F-HC.pdf) [Revit File ${icon}](https://www.truemfg.com/r/QF_TRUE_TUC-27F-HC_cat.rfa)`,
      "| Specifications |  |\n| --- | --- |\n| Model | TUC-27F-HC |\n| Weight (KG) | 87 |",
      "| Dimensions | Imperial | Metric |\n| --- | --- | --- |\n| Width | 27–5/8 | 702 |\n| Depth | 30–1/8 | 766 |\n| Height | 29–3/4 | 756 |\n| CORD LENGTH | 10 | 3.05 |",
      "| Electrical |  |\n| --- | --- |\n| Amps | 2.3 |",
      '- 30" (762 mm) deep,–1/2" (13 mm) thick, white cutting board.\n- ADA compliant models with 34" (864 mm) work surface height.',
    ].join("\n\n");
    const url = new URL("https://www.truemfg.com/product/tuc-27f-hc/");
    const page = { title: "TUC-27F-HC | True", markdown, image: null, url: null };
    expect(readPage(url, page, "")).toMatchObject({
      dims: { w: 702, d: 766, h: 756 },
      model: "TUC-27F-HC",
      file: { format: "rfa" },
    });
  });
});

describe("lo que se le dice", () => {
  const ask = (said: string) => {
    const { companies, wanted, only } = readAsk(said, []);
    return { companies, wanted, only };
  };
  it.each([
    ["Las empresas son True, Rational y Unox", ["True", "Rational", "Unox"], [], []],
    [
      "Ya, estas son las empresas: True, Rational, Unox. Busca equipos de este estilo, por ejemplo abatidores, etcétera",
      ["True", "Rational", "Unox"],
      ["abatidores"],
      [],
    ],
    ["agrega la empresa Electrolux Professional", ["Electrolux Professional"], [], []],
    ["agrega www.hoshizaki.com", ["www.hoshizaki.com"], [], []],
    ["busca abatidores", [], ["abatidores"], []],
    ["búscame un horno combi en Unox y Rational", [], ["horno combi"], ["Unox", "Rational"]],
    ["Busca abatidores. Las empresas son True y Unox", ["True", "Unox"], ["abatidores"], []],
    ["Las empresas son True y Unox, busca abatidores", ["True", "Unox"], ["abatidores"], []],
    ["True y Unox son las empresas", ["True", "Unox"], [], []],
    ["Necesito agregar la empresa Fagor", ["Fagor"], [], []],
    ["busca un mesón de 1,5 metros", [], ["mesón de 1,5 metros"], []],
    ["busca hornos en Zanussi", [], ["hornos"], ["Zanussi"]],
    ["busca hornos de la marca Rational", [], ["hornos"], ["Rational"]],
    ["horno marca Unox", [], ["horno"], ["Unox"]],
    ["horno de 10 bandejas en unox", [], ["horno de 10 bandejas"], ["unox"]],
    ["horno para pizzas", [], ["horno para pizzas"], []],
    [
      "busca abatidores, hornos combi y freidoras",
      [],
      ["abatidores", "hornos combi", "freidoras"],
      [],
    ],
    ["busca mesas de acero en la bodega", [], ["mesas de acero en la bodega"], []],
  ])("%s", (said, companies, wanted, only) => {
    expect(ask(said)).toEqual({ companies, wanted, only });
  });

  it("sacar una empresa no la agrega", () => {
    for (const said of ["Quita la empresa Unox", "saca a True de la lista", "ya no usamos Unox"]) {
      expect(readAsk(said, [])).toMatchObject({ removing: true, companies: [], wanted: [] });
    }
  });

  it("reconoce una dirección y rechaza lo que no se abre", () => {
    expect(siteIn("https://www.unox.com/es_cl/")).toBe("unox.com");
    expect(siteIn("marca.com.ar")).toBe("marca.com.ar");
    for (const bad of ["Unox", "127.0.0.1", "http://localhost", "www.pinterest.com", "a b.com"]) {
      expect(siteIn(bad)).toBeNull();
    }
  });
});

describe("la lista de empresas", () => {
  let dir: string;
  let db: Db;
  const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
  const outside: Outside = { web: web(), identify: null, haven: async () => [] };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "proveedores-"));
    vi.stubEnv("ARQUIAGENT_DEMO", "1");
    vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
    db = demoClient() as Db;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it("se agrega, se nombra de nuevo y se quita", async () => {
    // Unox ya estaba permitido, sin ser proveedor.
    expect(await listSuppliers(db, member)).toEqual([]);
    await addSupplier(db, member, UNOX);
    await addSupplier(db, member, TRUE);
    await addSupplier(db, member, { ...TRUE, name: "True Chile" });
    const now = await listSuppliers(db, member);
    expect(now.map((item) => item.name)).toEqual(["True Chile", "Unox"]);
    expect(suggestedFor(now)).toEqual([RATIONAL]);
    await removeSupplier(db, member, TRUE.site);
    expect(await listSuppliers(db, member)).toEqual([UNOX]);
    await expect(removeSupplier(db, member, TRUE.site)).rejects.toMatchObject({ status: 404 });
  });

  it("no toma un sitio reservado para otra cosa ni pasa del máximo", async () => {
    await db
      .from("source_allowlist")
      .insert({ org_id: member.orgId, domain: "texturas.com", purpose: "assets" });
    await expect(
      addSupplier(db, member, { site: "texturas.com", name: "T" }),
    ).rejects.toMatchObject({ code: "SITE" });
    await expect(removeSupplier(db, member, "texturas.com")).rejects.toMatchObject({ status: 404 });
    for (let i = 0; i < MAX_SUPPLIERS; i++) {
      await addSupplier(db, member, { site: `e${i}.com`, name: `E${i}` });
    }
    await expect(addSupplier(db, member, TRUE)).rejects.toMatchObject({ code: "FULL" });
  });

  it("una empresa desconocida no se adivina: se elige", async () => {
    const search = async () => [
      { url: "https://www.hoshizaki.com/", title: "Hoshizaki | Ice" },
      { url: "https://www.hoshizaki.com/b", title: "B" },
      { url: "https://es.wikipedia.org/wiki/Hoshizaki", title: "Wikipedia" },
      { url: "https://hoshizakiamerica.com/", title: "Hoshizaki America" },
    ];
    expect(await whichSupplier("Hoshizaki", web({ search }))).toEqual({
      name: "Hoshizaki",
      why: null,
      options: [
        { site: "hoshizaki.com", title: "Hoshizaki" },
        { site: "hoshizakiamerica.com", title: "Hoshizaki America" },
      ],
    });
    expect(await whichSupplier("Hoshizaki", null)).toMatchObject({ why: "not_connected" });
    expect(await whichSupplier("true manufacturing", null)).toEqual(TRUE);
  });

  it("anota las empresas y busca, de una vez", async () => {
    const told = await tellFinder(
      db,
      member,
      "Estas son las empresas: True, Rational, Unox y Acme. Busca hornos combi",
      outside,
    );
    expect(told.added.map((item) => item.name)).toEqual(["True", "Rational", "Unox"]);
    expect(told.unsure).toEqual([{ name: "Acme", options: [], why: "nothing" }]);
    expect(told.searches).toHaveLength(1);
    expect(told.searches[0]?.suppliers.map(({ name, state }) => [name, state])).toEqual([
      ["Rational", "ok"],
      ["True", "nothing"],
      ["Unox", "ok"],
    ]);
    const only = await tellFinder(db, member, "busca hornos combi en Unox", outside);
    expect(only.added).toEqual([]);
    expect(only.searches[0]?.suppliers.map((item) => item.name)).toEqual(["Unox"]);
  });

  it("una guardada no se vuelve a preguntar, y una nueva se pregunta antes de buscar", async () => {
    await addSupplier(db, member, { site: "zanussi.com", name: "Zanussi" });
    const search = vi.fn(async () => []);
    const asked = { ...outside, web: web({ search }) };
    const told = await tellFinder(db, member, "Las empresas son Zanussi y True", asked);
    expect(told).toMatchObject({ added: [TRUE], unsure: [] });
    expect(search).not.toHaveBeenCalled();
    const next = await tellFinder(db, member, "busca hornos en Fagor", asked);
    expect(next.searches).toEqual([]);
    expect(next.unsure.map((item) => item.name)).toEqual(["Fagor"]);
  });

  it("con la lista llena avisa cuál no cupo y busca igual", async () => {
    for (let i = 1; i < MAX_SUPPLIERS; i++) {
      await addSupplier(db, member, { site: `e${i}.com`, name: `E${i}` });
    }
    const told = await tellFinder(
      db,
      member,
      "Las empresas son True y Unox. Busca abatidores",
      outside,
    );
    expect(told).toMatchObject({ added: [TRUE], full: [UNOX] });
    expect(told.searches).toHaveLength(1);
  });

  it("con el tope usado al abrir, la opción queda por abrir y se dice", async () => {
    const read = async () => {
      throw new WebError("limit");
    };
    const found = await findAtSuppliers("horno combi", [UNOX], web({ read }));
    expect(found.internet).toBe("limit");
    expect(found.candidates.map((item) => item.state)).toEqual(["found"]);
  });

  it("un nombre solo también se busca, en sus empresas o en todo internet", async () => {
    const search = vi.fn(async () => []);
    const pages = vi.fn(web().pages);
    const both = { ...outside, web: web({ search, pages }) };
    // En todo internet no hace falta tener empresas.
    const wide = await tellFinder(db, member, "horno combi", both, "internet");
    expect(wide.searches).toMatchObject([{ query: "horno combi", suppliers: [] }]);
    expect(search).toHaveBeenCalledTimes(1);
    expect(pages).not.toHaveBeenCalled();
    // Lo que dice la frase manda sobre el selector.
    const named = await tellFinder(db, member, "horno combi en Unox", both, "internet");
    expect(named.searches[0]?.suppliers.map((item) => item.name)).toEqual(["Unox"]);
    const narrow = await tellFinder(db, member, "horno combi", both);
    expect(narrow.searches[0]?.suppliers).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("sin empresas pide que las diga", async () => {
    await expect(tellFinder(db, member, "busca abatidores", outside)).rejects.toMatchObject({
      code: "NO_SUPPLIERS",
    });
    await expect(tellFinder(db, member, "¡ya!", outside)).rejects.toMatchObject({
      code: "UNCLEAR",
    });
  });

  it("una opción sin abrir se abre antes de guardarla", async () => {
    await addSupplier(db, member, UNOX);
    const pages = async () =>
      Array.from({ length: 5 }, (_, i) => ({
        url: `https://www.unox.com/en_gb/ovens/combi-x${i}`,
        title: `Combi X${i}`,
      }));
    const { id } = await searchProducts(
      db,
      member,
      { text: "horno combi", photo: null, at: "suppliers" },
      { ...outside, web: web({ pages }) },
    );
    const none = { download: async () => null, downloadHaven: async () => null };
    await expect(saveOption(db, member, { search: id, option: 4 }, none)).rejects.toMatchObject({
      code: "NOT_READ",
    });
    expect((await readOption(db, member, id, 4, { web: web() })).state).toBe("read");
    const { product } = await saveOption(db, member, { search: id, option: 4 }, none);
    expect(product.dims).toEqual({ w: 750, d: 783, h: 843 });
  });

  it("la demostración también busca en proveedores", async () => {
    const found = await findAtSuppliers("horno combi", [UNOX, TRUE], demoWeb);
    expect(found.suppliers.map((item) => item.state)).toEqual(["ok", "nothing"]);
  });
});
