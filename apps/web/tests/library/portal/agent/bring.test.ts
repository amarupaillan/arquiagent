import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../../../lib/auth/session";
import { demoClient } from "../../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../../../lib/demo/store";
import { listProducts, saveOption } from "../../../../lib/library/store";
import type { Candidate } from "../../../../lib/library/types";
import type { Db } from "../../../../lib/plans/store";
import { accountsVault, mayDownload } from "../../../../lib/library/portal/accounts";
import { createDbVault, sealKey } from "../../../../lib/library/portal/db-vault";
import { createVault, type Vault } from "../../../../lib/library/portal/vault";
import { type BringDeps, bringFromPortal } from "../../../../lib/library/portal/agent/bring";
import { answerCode, MAX_VISITS, runOf, startRun } from "../../../../lib/library/portal/agent/runs";
import { fakeBrowser, reach, recipe, SITE } from "./fake-browser";
import { GLB } from "./fake-portal";

let dir: string;
let db: Db;
let vault: Vault;
let logged: string[];
let member: Member;
const supplier = { site: SITE, name: "Rational" };
const key = randomBytes(32);
const login = {
  user: "compras@example.com",
  password: "buena",
  login: "https://portal.rational-online.com/login",
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "portal-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
  vault = createDbVault(() => db, key);
  // Las visitas del día se cuentan por organización y viven en memoria.
  member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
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
  await vault.connect(member.orgId, SITE, { ...login, password }, member.userId);
  await vault.note(member.orgId, SITE, { termsBy: member.userId });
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

describe.each(["en la base", "en el computador"])("cuentas %s", (where) => {
  const other = "0b0b0b0b-0000-4000-8000-000000000001";
  beforeEach(() => {
    if (where === "en el computador") vault = createVault({ dir, keyFile: join(dir, "k", "key") });
  });

  it("guarda, dice cómo está y nunca muestra la clave", async () => {
    expect(await vault.view(member.orgId, SITE)).toMatchObject({ connected: false, termsAt: null });
    const saved = await vault.connect(member.orgId, SITE, login, member.userId);
    expect(saved).toMatchObject({ connected: true, state: "new", login: login.login });
    expect(JSON.stringify(saved)).not.toMatch(/buena|compras/);
    expect(await vault.secret(member.orgId, SITE)).toEqual(login);
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      expect(readFileSync(join(file.parentPath, file.name), "utf8")).not.toMatch(/buena|compras@/);
    }
    expect(logged.join()).not.toMatch(/buena|compras/);
  });

  it("no la abre otra organización ni otro sitio, y al cambiarla vuelve a quedar sin probar", async () => {
    await ready();
    expect(await vault.secret(other, SITE)).toBeNull();
    expect(await vault.view(other, SITE)).toMatchObject({ connected: false, login: null });
    await vault.disconnect(other, SITE);
    expect(await vault.secret(member.orgId, SITE)).toEqual(login);
    expect(await vault.secret(member.orgId, "unox.com")).toBeNull();
    await vault.note(member.orgId, SITE, { state: "rejected" });
    await vault.connect(member.orgId, SITE, { ...login, password: "otra" }, member.userId);
    expect(await stateNow()).toBe("new");
    expect(await vault.secret(member.orgId, SITE)).toMatchObject({ password: "otra" });
  });

  it("quitar la cuenta borra la clave y no lo que se confirmó del sitio", async () => {
    await ready();
    await vault.disconnect(member.orgId, SITE, member.userId);
    expect(await vault.secret(member.orgId, SITE)).toBeNull();
    const view = await vault.view(member.orgId, SITE);
    expect(view).toMatchObject({ connected: false, login: null });
    expect(view.termsAt).not.toBeNull();
  });
});

describe("la llave de la base", () => {
  it("con otra llave, o con lo guardado copiado a otro sitio, no se abre", async () => {
    await ready();
    const wrong = createDbVault(() => db, randomBytes(32));
    expect(await wrong.secret(member.orgId, SITE)).toBeNull();
    demoStore().change((tables) => {
      const [row] = tables.supplier_account;
      if (row) row.site = "unox.com";
    });
    expect(await vault.secret(member.orgId, "unox.com")).toBeNull();
  });

  it("una llave mal copiada se dice, en vez de guardar en otra parte", () => {
    expect(sealKey({})).toBeNull();
    const good = key.toString("base64");
    expect(sealKey({ SUPPLIER_SECRET_KEY: good })?.equals(key)).toBe(true);
    for (const bad of ["corta", randomBytes(16).toString("base64"), `${good}x`]) {
      expect(() => sealKey({ SUPPLIER_SECRET_KEY: bad })).toThrow(/mal copiada/);
    }
  });

  it("queda registrado qué pasó, sin el usuario del portal", async () => {
    await ready();
    await vault.note(member.orgId, SITE, { state: "ok" });
    await vault.disconnect(member.orgId, SITE, member.userId);
    const log = demoStore().read().supplier_account_log;
    expect(log.map((row) => row.event)).toEqual(["saved", "terms", "ok", "disconnected"]);
    expect(JSON.stringify(log)).not.toContain("compras");
  });
});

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
      // (20261222160000_library_tags.sql, en la rama maqueta-edicion-libre).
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
    await vault.connect(member.orgId, SITE, login, member.userId);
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
      answerCode({ ...member, orgId: "otra" } as Member, SITE, run.id, "482913"),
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

    const accounts = accountsVault();
    // Confirmar las condiciones no basta: falta quién dio el permiso.
    await accounts?.note(member.orgId, "truemfg.com", { termsBy: member.userId });
    expect(await save()).toMatchObject({ needsPermission: true });
    await accounts?.note(member.orgId, "truemfg.com", {
      termsBy: member.userId,
      permission: "correo de Ana Soto, 5 de enero",
    });
    const saved = await save();
    expect(saved.needsPermission).toBeUndefined();
    expect(saved.product.model3d?.ready).toBe(true);
  });

  it("si no se puede saber, no se baja; las demás empresas no lo necesitan", async () => {
    const broken = (): never => {
      throw new Error("sin base");
    };
    expect(await mayDownload(member, "truemfg.com", broken)).toBe(false);
    expect(await mayDownload(member, "truemfg.com", () => null)).toBe(false);
    expect(await mayDownload(member, "unox.com", broken)).toBe(true);
  });
});
