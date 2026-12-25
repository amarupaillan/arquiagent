import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../../../lib/auth/session";
import { demoClient } from "../../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../../../lib/demo/store";
import { listProducts, saveOption } from "../../../../lib/library/store";
import type { Candidate } from "../../../../lib/library/types";
import { oneAtATime } from "../../../../lib/plans/jobs";
import type { Db } from "../../../../lib/plans/store";
import { accountsOf, mayDownload } from "../../../../lib/library/portal/accounts";
import type { Vault } from "../../../../lib/library/portal/vault";
import { type BringDeps, bringFromPortal } from "../../../../lib/library/portal/agent/bring";
import { BrowserError } from "../../../../lib/library/portal/agent/browser";
import {
  answerCode,
  endRun,
  MAX_VISITS,
  runOf,
  startRun,
} from "../../../../lib/library/portal/agent/runs";
import { fakeBrowser, reach, recipe, SITE } from "./fake-browser";
import { GLB } from "./fake-portal";

let dir: string;
let db: Db;
let vault: Vault;
let logged: string[];
let member: Member;
const supplier = { site: SITE, name: "Rational" };
const login = {
  user: "compras@example.com",
  password: "buena",
  login: "https://portal.rational-online.com/login",
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "portal-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
  member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
  vault = accountsOf(db, member);
  await db
    .from("source_allowlist")
    .insert({ org_id: member.orgId, domain: SITE, purpose: "catalog" });
  (globalThis as Record<symbol, Map<string, unknown>>)[
    Symbol.for("arquiagent.portal-visits")
  ]?.clear();
  (globalThis as Record<symbol, Map<string, unknown>>)[
    Symbol.for("arquiagent.portal-runs")
  ]?.clear();
  logged = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.join(" ")));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const ready = async (password = login.password): Promise<void> => {
  await vault.connect(member.orgId, SITE, { ...login, password });
  await vault.note(member.orgId, SITE, { terms: true });
};
const who = () => ({ db, member, supplier, vault });
const stateNow = async () => (await vault.view(member.orgId, SITE)).state;
const fileFor = (url: string): Uint8Array => {
  const bytes = new Uint8Array(GLB);
  bytes[bytes.length - 1] = url.length + url.charCodeAt(url.length - 5);
  return bytes;
};
const depsFor = (fake: ReturnType<typeof fakeBrowser>, over: BringDeps = {}): BringDeps => ({
  launch: async () => fake.browser,
  recipe,
  reach,
  gather: { restMs: 0 },
  signIn: { settleMs: 400, pollMs: 5 },
  download: async (url) => fileFor(url),
  ...over,
});
const bring = (deps: BringDeps, askCode = async (): Promise<string | null> => null) =>
  bringFromPortal(who(), "horno combi", { askCode, onStep: () => undefined }, deps);

describe("traer de un portal", () => {
  it("entra, deja los 3D en la librería como de marca y la segunda vez no repite", async () => {
    await ready();
    const fake = fakeBrowser();
    const first = await bring(depsFor(fake));
    expect(first.added.map(({ name, ready: glb }) => [name, glb])).toEqual([
      ["iCombi Pro 6-1/1", true],
      ["iCombi Pro 10-1/1", true],
    ]);
    const saved = demoStore().read().catalog_item;
    for (const row of saved) {
      expect(row).toMatchObject({ brand: "Rational", status: "draft" });
      // Con marca, y con la dirección de su fuente en la clave, la base lo etiqueta `certified`
      // (20261222170000_library_tags.sql).
      expect(String(row.source_key).startsWith(`web:${String(row.source_url)}`)).toBe(true);
    }
    expect(fake.closed()).toBe(1);
    expect(await stateNow()).toBe("ok");

    const download = vi.fn(async (url: string) => fileFor(url));
    const again = await bring(depsFor(fakeBrowser(), { download }));
    expect(again).toMatchObject({ added: [], completed: [], failed: [] });
    expect(again.repeated).toHaveLength(2);
    expect(download).not.toHaveBeenCalled();
    expect(demoStore().read().catalog_item).toHaveLength(2);
  });

  it("al que ya estaba desde la web pública le agrega su 3D, sin cambiar lo demás", async () => {
    await ready();
    const { data } = await db
      .from("catalog_item")
      .insert({
        org_id: member.orgId,
        category: "horno combi",
        name: "ICOMBI PRO 6 1/1",
        brand: "Rational",
        dims_mm: { w: 850, d: 842, h: 754 },
        source_url: "https://www.rational-online.com/es/icombi",
        source_key: "web:https://www.rational-online.com/es/icombi",
      })
      .select("id")
      .single();
    const result = await bring(depsFor(fakeBrowser({ models: ["iCombi Pro 6-1/1"] })));
    expect(result).toMatchObject({ added: [], completed: [{ id: data?.id }] });
    const [product] = await listProducts(db, member, { ids: [String(data?.id)] });
    expect(product).toMatchObject({
      name: "ICOMBI PRO 6 1/1",
      dims: { w: 850, d: 842, h: 754 },
      model3d: { ready: true },
    });
  });

  it("mientras baja y convierte se puede guardar, y lo que se guardó ahí no se repite", async () => {
    await ready();
    let isFree = false;
    const result = await bring(
      depsFor(fakeBrowser(), {
        download: async (url) => {
          // Si el portal tuviera tomado el turno de guardar, esto no terminaría nunca.
          await oneAtATime("libreria:guardar", async () => {
            isFree = true;
            await db.from("catalog_item").insert({
              org_id: member.orgId,
              name: "iCombi Pro 6-1/1",
              category: "horno",
              brand: "Rational",
              model: "iCombi Pro 6-1/1",
              source_url: "https://www.rational-online.com/icombi",
              source_key: "web:https://www.rational-online.com/icombi",
            });
          });
          return fileFor(url);
        },
      }),
    );
    expect(isFree).toBe(true);
    expect(result.completed.map((one) => one.name)).toContain("iCombi Pro 6-1/1");
    const names = demoStore()
      .read()
      .catalog_item.map((row) => row.name);
    expect(names.filter((name) => name === "iCombi Pro 10-1/1")).toHaveLength(1);
  });

  it("un archivo que comparten dos modelos se guarda una vez, y uno que no es 3D no entra", async () => {
    await ready();
    const same = await bring(depsFor(fakeBrowser(), { download: async () => GLB }));
    expect(same.added).toHaveLength(2);
    expect(demoStore().read().asset).toHaveLength(1);
    const html = new TextEncoder().encode("<html>Ingrese</html>");
    const models = ["iCombi Classic 6-1/1", "iCombi Classic 10-1/1"];
    const bad = await bring(
      depsFor(fakeBrowser({ models }), {
        download: async (url) => (url.includes("/0") ? html : null),
      }),
    );
    expect(bad).toMatchObject({ added: [], failed: models });
    expect(demoStore().read().catalog_item).toHaveLength(2);
  });

  it("un STEP del portal queda listo para la maqueta, y compartido se guarda una sola vez", async () => {
    await ready();
    const at = "../../../../../../packages/model-convert/tests/files/horno.step.gz";
    const step = new Uint8Array(gunzipSync(readFileSync(join(import.meta.dirname, at))));
    const { added } = await bring(depsFor(fakeBrowser(), { download: async () => step }));
    expect(added.map(({ ready: glb }) => glb)).toEqual([true, true]);
    const assets = demoStore().read().asset;
    expect(assets).toHaveLength(1);
    expect(assets[0]?.meta).toMatchObject({ format: "glb", original: { format: "step" } });
  }, 60_000);

  it("con la clave rechazada prueba una vez y no vuelve a entrar hasta que la cambien", async () => {
    await ready("mala");
    const fake = fakeBrowser();
    await expect(bring(depsFor(fake))).rejects.toMatchObject({ code: "REJECTED" });
    expect(fake.typed).toHaveLength(1);
    expect(fake.closed()).toBe(1);
    expect(await stateNow()).toBe("rejected");
    await expect(bring(depsFor(fake))).rejects.toMatchObject({ code: "REJECTED" });
    expect(fake.typed).toHaveLength(1);
    expect(logged.join()).not.toMatch(/mala|compras/);
    await ready();
    await expect(bring(depsFor(fakeBrowser()))).resolves.toBeDefined();
  });

  it("con la clave escrita solo habla con el portal, y anota el intento antes de mandarla", async () => {
    await ready();
    const fake = fakeBrowser();
    const note = vi.spyOn(vault, "note");
    note.mockImplementation(async (org, site, change) => {
      if (change.state) fake.steps.push(change.state);
      return vault.view(org, site);
    });
    await bring(depsFor(fake));
    expect(fake.steps).toEqual([
      "tried",
      `solo portal.${SITE}`,
      "clave",
      "en blanco",
      "abierto",
      "ok",
    ]);
  });

  it("si se corta después de mandar la clave, queda sin confirmar", async () => {
    await ready();
    const fake = fakeBrowser();
    const { page } = fake.browser;
    fake.browser.page = async () => {
      const real = await page();
      const run = real.run;
      real.run = async (script, ...args) => {
        const answer = await run(script, ...args);
        if (fake.typed.length > 0) throw new BrowserError("lost");
        return answer as never;
      };
      return real;
    };
    await expect(bring(depsFor(fake))).rejects.toMatchObject({ code: "PORTAL" });
    expect(await stateNow()).toBe("tried");
  });

  it("si algo revienta a la mitad, el navegador queda cerrado", async () => {
    await ready();
    const fake = fakeBrowser();
    const download = async (): Promise<never> => {
      throw new Error("corte");
    };
    await expect(bring(depsFor(fake, { download }))).rejects.toThrow("corte");
    expect(fake.closed()).toBe(1);
    // La clave sí sirvió.
    expect(await stateNow()).toBe("ok");
  });

  it("sin navegador, sin cuenta o sin confirmar las condiciones no se entra", async () => {
    const launch = vi.fn(async () => fakeBrowser().browser);
    await expect(bring(depsFor(fakeBrowser(), { launch }))).rejects.toMatchObject({
      code: "NO_ACCOUNT",
    });
    await vault.connect(member.orgId, SITE, login);
    await expect(bring(depsFor(fakeBrowser(), { launch }))).rejects.toMatchObject({
      code: "TERMS",
    });
    expect(launch).not.toHaveBeenCalled();
    await ready();
    await expect(bring({ recipe, reach })).rejects.toMatchObject({ code: "DEMO" });
    vi.stubEnv("ARQUIAGENT_DEMO", "");
    await expect(bring({ recipe, reach, env: {} })).rejects.toMatchObject({ code: "NO_BROWSER" });
  });
});

describe("visita con código", () => {
  const until = (step: string) =>
    vi.waitFor(() => expect(runOf(member, SITE)?.step).toBe(step), { timeout: 3_000 });

  it("espera el código de la persona, y con él termina", async () => {
    await ready();
    const run = startRun(who(), "horno combi", depsFor(fakeBrowser({ code: "482913" })));
    await until("code");
    expect(() => startRun(who(), "otro horno", {})).toThrow(/andando/);
    expect(() => answerCode(member, SITE, "otra-visita", "482913")).toThrow();
    expect(() =>
      answerCode({ ...member, userId: "otra persona" }, SITE, run.id, "482913"),
    ).toThrow();
    answerCode(member, SITE, run.id, "482913");
    await until("done");
    expect(runOf(member, SITE)?.result?.added).toHaveLength(2);
    expect(JSON.stringify(runOf(member, SITE))).not.toContain("482913");
  });

  it("si el código no llega, se detiene sin dar la clave por mala", async () => {
    await ready();
    startRun(who(), "horno combi", depsFor(fakeBrowser({ code: "1" })), 30);
    await until("failed");
    expect(runOf(member, SITE)?.problem?.code).toBe("CODE_MISSED");
    expect(await stateNow()).toBe("code");
  });

  it("si el código pide ir a otra parte, no dice que la clave no salió", async () => {
    await ready();
    const fake = fakeBrowser({ code: "123456", codeMoved: true });
    const asked = bringFromPortal(
      who(),
      "iCombi Pro",
      { askCode: async () => "123456", onStep: () => undefined },
      depsFor(fake),
    );
    await expect(asked).rejects.toMatchObject({ code: "UNPROVEN" });
    expect(await stateNow()).toBe("tried");
  });

  it("al cambiar o quitar la cuenta, la visita se corta y no anota ni guarda nada más", async () => {
    await ready();
    const fake = fakeBrowser();
    let late: (bytes: Uint8Array) => void = () => undefined;
    const asked: string[] = [];
    const download = (url: string): Promise<Uint8Array> => {
      asked.push(url);
      return new Promise((done) => (late = done));
    };
    startRun(who(), "iCombi Pro", depsFor(fake, { download }));
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    // La descarga sigue pendiente, y aun así termina.
    await endRun(member, SITE);
    expect(fake.closed()).toBeGreaterThan(0);
    await vault.connect(member.orgId, SITE, { ...login, password: "nueva" });
    late(fileFor(asked[0]!));
    await new Promise((done) => setTimeout(done, 30));
    expect(asked).toHaveLength(1);
    expect(await stateNow()).toBe("new");
    expect((await listProducts(db, member)).filter((p) => p.brand === "Rational")).toEqual([]);
  });

  it("detenida antes de escribir la clave, no la manda", async () => {
    await ready();
    const fake = fakeBrowser();
    startRun(who(), "iCombi Pro", depsFor(fake));
    await endRun(member, SITE);
    expect(fake.typed).toEqual([]);
    expect(await stateNow()).toBe("new");
    expect(runOf(member, SITE)?.step).toBe("stopped");
  });

  it("tiene un tope de entradas al día", async () => {
    await ready();
    for (let i = 0; i < MAX_VISITS; i += 1) {
      startRun(who(), "horno combi", { env: {} });
      await until("failed");
    }
    expect(() => startRun(who(), "horno combi", {})).toThrow(/muchas veces/);
  });
});

describe("permiso escrito de True", () => {
  const item: Candidate = {
    origin: "web",
    url: "https://www.truemfg.com/product/ts-49-hc/",
    site: "truemfg.com",
    title: "TS-49-HC",
    brand: "True",
    model: "TS-49-HC",
    family: "equipment",
    category: "refrigerador",
    mount: "floor",
    state: "read",
    dims: { w: 1375, d: 750, h: 1991 },
    dimsSource: null,
    dimsUnclear: false,
    photo: "https://www.truemfg.com/a.png",
    file: { url: "https://www.truemfg.com/a.glb", format: "glb" },
    ready: true,
    license: "manufacturer",
    licenseUrl: null,
    attribution: "True",
    saved: null,
  };

  it("sin él no baja ningún archivo; con él, sí", async () => {
    await db
      .from("source_allowlist")
      .insert({ org_id: member.orgId, domain: "truemfg.com", purpose: "catalog" });
    const { data } = await db
      .from("library_search")
      .insert({ org_id: member.orgId, query: "x", candidates: [item] as never })
      .select("id")
      .single();
    const download = vi.fn(async () => GLB);
    const save = () =>
      saveOption(db, member, { search: String(data?.id), option: 0 }, { download });
    expect(await save()).toMatchObject({ needsPermission: true, product: { model3d: null } });
    expect(await save()).toMatchObject({ needsPermission: true, repeated: true });
    expect(download).not.toHaveBeenCalled();

    // Confirmar las condiciones no basta: falta quién dio el permiso.
    await vault.note(member.orgId, "truemfg.com", { terms: true });
    expect(await save()).toMatchObject({ needsPermission: true });
    await vault.note(member.orgId, "truemfg.com", {
      terms: true,
      permission: "correo de Ana Soto, 5 de enero",
    });
    const saved = await save();
    expect(saved.needsPermission).toBeUndefined();
    expect(saved.product.model3d?.ready).toBe(true);
  });

  it("si no se puede saber, no se baja; las demás empresas no lo necesitan", async () => {
    const broken = {
      from: () => {
        throw new Error("sin base");
      },
    } as unknown as Db;
    expect(await mayDownload(broken, member, "truemfg.com")).toBe(false);
    expect(await mayDownload(broken, member, "unox.com")).toBe(true);
  });
});
