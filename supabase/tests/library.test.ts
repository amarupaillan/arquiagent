import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Librería: quién guarda, quita, permite sitios y busca. Y que nada cruce de organización.
let c: pg.Client;
let w: World;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
});
afterEach(async () => {
  await c.query("rollback");
});

const as = (uid: string) => assume(c, { as: "user", uid });
const CHECK = "23514";

const insertItem = (over: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = {
    org_id: w.orgA,
    category: "horno combi",
    name: "Horno combi Unox",
    family: "equipment",
    dims_mm: JSON.stringify({ w: 750, d: 783, h: 843 }),
    ...over,
  };
  const keys = Object.keys(row);
  return attempt(
    c,
    `insert into public.catalog_item (${keys.join(", ")})
     values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id, created_by`,
    Object.values(row),
  );
};
const insertAsset = (over: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = {
    org_id: w.orgA,
    kind: "model",
    name: "Horno",
    license: "manufacturer",
    storage_path: `${w.orgA}/library/a.glb`,
    sha256: "b".repeat(64),
    provisional: true,
    ...over,
  };
  const keys = Object.keys(row);
  return attempt(
    c,
    `insert into public.asset (${keys.join(", ")})
     values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    Object.values(row),
  );
};

describe("productos", () => {
  it("el arquitecto guarda un borrador y queda firmado por él", async () => {
    await as(w.users.architect);
    const saved = await insertItem();
    expect(saved.error).toBeUndefined();
    expect(saved.rows[0]?.created_by).toBe(w.users.architect);
    expect((await insertItem({ created_by: w.users.admin })).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(
      (await insertItem({ status: "confirmed", confirmed_by: w.users.architect })).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("quien solo mira no guarda, y nadie guarda en otra organización", async () => {
    await as(w.users.viewer);
    expect((await insertItem()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await as(w.users.architect);
    expect((await insertItem({ org_id: w.orgB })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("la misma fuente no entra dos veces, y en otra organización sí", async () => {
    const key = "https://www.unox.com/x#XEVC";
    await as(w.users.architect);
    expect((await insertItem({ source_key: key })).error).toBeUndefined();
    expect((await insertItem({ source_key: key })).error?.code).toBe("23505");
    await as(w.users.adminB);
    expect((await insertItem({ org_id: w.orgB, source_key: key })).error).toBeUndefined();
  });

  it("las medidas van completas y en rango, o no van", async () => {
    await as(w.users.architect);
    expect((await insertItem({ dims_mm: null })).error).toBeUndefined();
    for (const bad of [{ w: 1, d: 2 }, { w: "750", d: 1, h: 1 }, { w: 0, d: 1, h: 1 }, [], 5]) {
      expect((await insertItem({ dims_mm: JSON.stringify(bad) })).error?.code).toBe(CHECK);
    }
  });

  it("no usa la foto ni el modelo de otra organización", async () => {
    await as(w.users.architect);
    expect((await insertItem({ photo_asset_id: w.assetA })).error).toBeUndefined();
    expect((await insertItem({ photo_asset_id: w.assetB })).error).toBeDefined();
    expect((await insertItem({ model_asset_id: w.assetB })).error).toBeDefined();
  });

  it("se saca un borrador; lo confirmado y lo ajeno no", async () => {
    await as(w.users.architect);
    const id = (await insertItem()).rows[0]?.id;
    const remove = () => attempt(c, "delete from public.catalog_item where id = $1", [id]);
    await as(w.users.viewer);
    expect((await remove()).rowCount).toBe(0);
    await as(w.users.adminB);
    expect((await remove()).rowCount).toBe(0);
    await as(w.users.architect);
    await c.query("savepoint before");
    expect((await remove()).rowCount).toBe(1);
    await c.query("rollback to savepoint before");
    await c.query(
      "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
      [id, w.users.architect],
    );
    expect((await remove()).rowCount).toBe(0);
  });
});

describe("archivos", () => {
  it("el arquitecto agrega modelos y fotos, siempre por confirmar", async () => {
    await as(w.users.architect);
    expect(
      (await insertAsset({ license_url: "https://www.unox.com/legal" })).error,
    ).toBeUndefined();
    expect((await insertAsset({ provisional: false })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await insertAsset({ kind: "texture" })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await insertAsset({ license_url: "javascript:alert(1)" })).error?.code).toBe(CHECK);
    await as(w.users.viewer);
    expect((await insertAsset()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("sube solo a la carpeta de la librería de su organización", async () => {
    const put = (name: string) =>
      attempt(c, "insert into storage.objects (bucket_id, name) values ('assets', $1)", [name]);
    await as(w.users.architect);
    expect((await put(`${w.orgA}/library/a.glb`)).error).toBeUndefined();
    expect((await put(`${w.orgA}/tex/a.png`)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await put(`${w.orgB}/library/a.glb`)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await as(w.users.viewer);
    expect((await put(`${w.orgA}/library/b.glb`)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("sitios permitidos", () => {
  const allow = (domain: string, org = w.orgA, purpose: string | null = "catalog") =>
    attempt(
      c,
      "insert into public.source_allowlist (org_id, domain, purpose) values ($1, $2, $3)",
      [org, domain, purpose],
    );
  it("el arquitecto agrega uno, bien escrito y en su organización", async () => {
    await as(w.users.architect);
    expect((await allow("unox.com")).error).toBeUndefined();
    expect((await allow("https://unox.com/")).error?.code).toBe(CHECK);
    expect((await allow("rational-online.com", w.orgB)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await as(w.users.viewer);
    expect((await allow("truemfg.com")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el arquitecto nombra y quita empresas del catálogo, y nada más", async () => {
    const rename = (domain: string, name: string | null) =>
      attempt(c, "update public.source_allowlist set name = $2 where domain = $1", [domain, name]);
    const remove = (domain: string) =>
      attempt(c, "delete from public.source_allowlist where domain = $1", [domain]);
    await as(w.users.admin);
    expect((await allow("unox.com")).error).toBeUndefined();
    expect((await allow("texturas.com", w.orgA, "assets")).error).toBeUndefined();
    expect((await allow("sinuso.com", w.orgA, null)).error).toBeUndefined();
    await as(w.users.adminB);
    expect((await allow("rational-online.com", w.orgB)).error).toBeUndefined();

    await as(w.users.viewer);
    expect((await rename("unox.com", "Unox")).rowCount).toBe(0);
    expect((await remove("unox.com")).rowCount).toBe(0);

    await as(w.users.architect);
    expect((await rename("unox.com", "Unox")).rowCount).toBe(1);
    expect((await rename("unox.com", " ")).error?.code).toBe(CHECK);
    for (const other of ["texturas.com", "sinuso.com", "rational-online.com"]) {
      expect((await rename(other, "X")).rowCount).toBe(0);
      expect((await remove(other)).rowCount).toBe(0);
    }
    const reuse = "update public.source_allowlist set purpose = 'assets' where domain = 'unox.com'";
    expect((await attempt(c, reuse)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await remove("unox.com")).rowCount).toBe(1);
  });
});

describe("búsquedas", () => {
  const search = (org: string) =>
    attempt(
      c,
      "insert into public.library_search (org_id, query) values ($1, 'horno') returning id",
      [org],
    );
  const change = (id: unknown) =>
    attempt(c, "update public.library_search set candidates = '[{}]' where id = $1", [id]);
  const seen = async () => (await attempt(c, "select id from public.library_search")).rows.length;

  it("la guarda y la cambia quien la hizo; la ve su organización", async () => {
    await as(w.users.architect);
    const id = (await search(w.orgA)).rows[0]?.id;
    expect((await change(id)).rowCount).toBe(1);
    await as(w.users.admin);
    expect((await change(id)).rowCount).toBe(0);
    await as(w.users.viewer);
    expect(await seen()).toBe(1);
    expect((await search(w.orgA)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await as(w.users.adminB);
    expect(await seen()).toBe(0);
    expect((await search(w.orgA)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("los agentes y quien no entró no la ven", async () => {
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await attempt(c, "select 1 from public.library_search")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    await assume(c, { as: "anon" });
    expect((await attempt(c, "select 1 from public.library_search")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});
