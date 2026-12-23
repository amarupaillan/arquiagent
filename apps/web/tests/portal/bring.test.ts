import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../lib/demo/store";
import { listProducts, saveOption } from "../../lib/library/store";
import type { Candidate } from "../../lib/library/types";
import type { Db } from "../../lib/plans/store";
import {
  beginVisit,
  connectAccount,
  disconnectAccount,
  listPortals,
  MAX_VISITS,
  setTerms,
} from "../../lib/portal/accounts";
import { type BringDeps, bringFromPortal } from "../../lib/portal/bring";
import { answerCode, runOf, startRun } from "../../lib/portal/runs";
import { fakeBrowser, reach, recipe, SITE } from "./fake-browser";
import { GLB } from "./fake-portal";

let dir: string;
let db: Db;
let logged: string[];
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const env = { SUPPLIER_SECRET_KEY: randomBytes(32).toString("base64"), PORTAL_BROWSER_BIN: "x" };
const admin = (): Db => db;
const login = { user: "compras@example.com", password: "buena" };
const TERMS = { terms: "allowed", url: "https://example.com/terms", permissionNote: null } as const;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "portal-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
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
  await connectAccount(db, member, SITE, { ...login, password }, admin, env);
  await setTerms(db, member, SITE, TERMS);
};
const fileFor = (url: string): Uint8Array => {
  const bytes = new Uint8Array(GLB);
  bytes[bytes.length - 1] = url.length + url.charCodeAt(url.length - 5);
  return bytes;
};
const depsFor = (fake: ReturnType<typeof fakeBrowser>, over: BringDeps = {}): BringDeps => ({
  launch: async () => fake.browser,
  admin,
  env,
  recipe,
  reach,
  gather: { restMs: 0 },
  signIn: { settleMs: 400, pollMs: 5 },
  download: async (url) => fileFor(url),
  ...over,
});
const bring = (deps: BringDeps, askCode = async (): Promise<string | null> => null) =>
  bringFromPortal(db, member, SITE, "horno combi", { askCode, onStep: () => undefined }, deps);
const events = (): unknown[] =>
  demoStore()
    .read()
    .supplier_account_log.map((row) => row.event);
const account = () => demoStore().read().supplier_account[0];

describe("cuenta de un portal", () => {
  it("dice qué falta y nunca devuelve la clave", async () => {
    const needs = async () => (await listPortals(db, member))[0]?.needs;
    expect(await needs()).toBe("account");
    const saved = await connectAccount(db, member, SITE, login, admin, env);
    expect(JSON.stringify(saved)).not.toMatch(/buena|compras/);
    expect(await needs()).toBe("terms");
    await setTerms(db, member, SITE, TERMS);
    expect(await needs()).toBeNull();
    // Ni en la base ni en la consola queda legible.
    expect(readFileSync(join(dir, "db.json"), "utf8")).not.toMatch(/buena|compras@/);
    expect(logged.join()).not.toMatch(/buena|compras/);
  });

  it("sin cuenta, sin términos o prohibido no se entra", async () => {
    const begin = () => beginVisit(db, member, SITE, admin, env);
    await expect(begin()).rejects.toMatchObject({ code: "NO_ACCOUNT" });
    await connectAccount(db, member, SITE, login, admin, env);
    await expect(begin()).rejects.toMatchObject({ code: "TERMS" });
    await setTerms(db, member, SITE, { ...TERMS, terms: "forbidden" });
    await expect(begin()).rejects.toMatchObject({ code: "TERMS" });
    expect(events()).toEqual(["saved"]);
  });

  it("una visita a la vez, y una que se cortó no la deja tomada para siempre", async () => {
    await ready();
    const begin = () => beginVisit(db, member, SITE, admin, env);
    const results = await Promise.allSettled([begin(), begin()]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    await expect(begin()).rejects.toMatchObject({ code: "BUSY" });
    demoStore().change((tables) => {
      const [row] = tables.supplier_account;
      if (row) row.busy_since = new Date(Date.now() - 3_600_000).toISOString();
    });
    await expect(begin()).resolves.toBeDefined();
  });

  it("tiene un tope de visitas al día", async () => {
    await ready();
    for (let i = 0; i < MAX_VISITS; i += 1) {
      await (await beginVisit(db, member, SITE, admin, env)).end("signed_in");
    }
    await expect(beginVisit(db, member, SITE, admin, env)).rejects.toMatchObject({ code: "LIMIT" });
  });

  it("desconectar deja el registro; cambiar la clave no crea otra cuenta", async () => {
    await ready();
    await ready("otra");
    expect(demoStore().read().supplier_account).toHaveLength(1);
    expect(demoStore().read().supplier_account_secret).toHaveLength(1);
    await disconnectAccount(db, member, SITE, admin);
    expect(events()).toEqual(["saved", "saved", "disconnected"]);
    expect((await listPortals(db, member))[0]?.needs).toBe("account");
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
    expect(account()).toMatchObject({ status: "connected", busy_since: null });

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
    expect(account()).toMatchObject({ status: "rejected", busy_since: null });
    await expect(bring(depsFor(fake))).rejects.toMatchObject({ code: "REJECTED" });
    expect(fake.typed).toHaveLength(1);
    expect(logged.join()).not.toMatch(/mala|compras/);
    await ready();
    await expect(bring(depsFor(fakeBrowser()))).resolves.toBeDefined();
  });

  it("si algo revienta a la mitad, la cuenta queda libre y el navegador, cerrado", async () => {
    await ready();
    const fake = fakeBrowser();
    const download = async (): Promise<never> => {
      throw new Error("corte");
    };
    await expect(bring(depsFor(fake, { download }))).rejects.toThrow("corte");
    expect(fake.closed()).toBe(1);
    expect(account()).toMatchObject({ busy_since: null });
    expect(events().at(-1)).toBe("failed");
  });

  it("sin navegador instalado lo dice, sin tocar la cuenta", async () => {
    await ready();
    const deps: BringDeps = { admin, env: { ...env, PORTAL_BROWSER_BIN: "" }, recipe, reach };
    await expect(bring(deps)).rejects.toMatchObject({ code: "NO_BROWSER" });
    expect(events()).toEqual(["saved"]);
  });
});

describe("visita con código", () => {
  const until = (step: string) =>
    vi.waitFor(() => expect(runOf(member, SITE)?.step).toBe(step), { timeout: 3_000 });

  it("espera el código de la persona, y con él termina", async () => {
    await ready();
    const run = startRun(db, member, SITE, "horno combi", depsFor(fakeBrowser({ code: "482913" })));
    await until("code");
    expect(() => startRun(db, member, SITE, "otro horno", {})).toThrow(/andando/);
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
    startRun(db, member, SITE, "horno combi", depsFor(fakeBrowser({ code: "1" })), 30);
    await until("failed");
    expect(runOf(member, SITE)?.problem?.code).toBe("CODE_MISSED");
    expect(account()).toMatchObject({ status: "untested", busy_since: null });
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

    await expect(setTerms(db, member, "truemfg.com", TERMS)).rejects.toMatchObject({
      code: "WRITTEN",
    });
    const permissionNote = "correo de Ana Soto, 5 de enero";
    await setTerms(db, member, "truemfg.com", { ...TERMS, permissionNote });
    const saved = await save();
    expect(saved.needsPermission).toBeUndefined();
    expect(saved.product.model3d?.ready).toBe(true);
  });
});
