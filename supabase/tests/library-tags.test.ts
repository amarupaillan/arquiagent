import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Etiquetas: la base decide qué es de marca y qué es propio, y lo de marca no se modifica.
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
const DIMS = JSON.stringify({ w: 1200, d: 300, h: 400 });

const insert = (over: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = {
    org_id: w.orgA,
    category: "horno",
    name: "Horno",
    ...over,
  };
  const keys = Object.keys(row);
  return attempt(
    c,
    `insert into public.catalog_item (${keys.join(", ")})
     values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id, tag`,
    Object.values(row),
  );
};
const unox = (over: Record<string, unknown> = {}) =>
  insert({
    source_key: "web:https://www.unox.com/xevc",
    source_url: "https://www.unox.com/xevc",
    brand: "Unox",
    model: "XEVC-0711",
    dims_mm: DIMS,
    ...over,
  });
const own = (over: Record<string, unknown> = {}) =>
  insert({
    category: "repisa",
    name: "Repisa 1200 × 300",
    source_key: "own:abc",
    tag: "own",
    dims_mm: DIMS,
    component: JSON.stringify({ parts: { shelf: { surface: { kind: "grid" } } } }),
    build: JSON.stringify({ shelf: false }),
    ...over,
  });
const change = (id: unknown, set: string) =>
  attempt(c, `update public.catalog_item set ${set} where id = $1`, [id]);

describe("la etiqueta la decide el origen", () => {
  it("sin decirla, queda la que corresponde", async () => {
    await as(w.users.architect);
    expect((await unox()).rows[0]?.tag).toBe("certified");
    expect(
      (await insert({ source_key: "polyhaven:https://x.com/a", brand: "X" })).rows[0]?.tag,
    ).toBe("file");
    const other = { source_key: "web:https://www.unox.com/b", brand: null };
    expect((await unox(other)).rows[0]?.tag).toBe("file");
    expect((await insert()).rows[0]?.tag).toBe("file");
  });

  it.each([
    ["de marca, sin serlo", { tag: "certified" }],
    [
      "de marca, con otra dirección",
      {
        tag: "certified",
        brand: "Unox",
        source_key: "web:https://www.unox.com/x",
        source_url: "https://otra.com/x",
      },
    ],
    ["de marca, siendo propio", { tag: "certified", source_key: "own:1", dims_mm: DIMS }],
    ["propio, siendo un archivo", { tag: "own", source_key: "polyhaven:https://x.com/a" }],
    ["una que no existe", { tag: "base" }],
  ])("no se puede poner a mano: %s", async (_name, over) => {
    await as(w.users.admin);
    expect((await insert(over)).error?.code).toBe(CHECK);
  });

  it("uno de marca no se guarda como propio", async () => {
    await as(w.users.architect);
    expect((await unox({ tag: "own" })).error?.code).toBe(CHECK);
    expect((await own({ brand: "Unox" })).error?.code).toBe(CHECK);
    expect((await own({ source_url: "https://www.unox.com/x" })).error?.code).toBe(CHECK);
  });
});

describe("lo de marca no se modifica", () => {
  it.each([
    "brand = null",
    "model = 'otro'",
    "name = 'otro'",
    "category = 'otra'",
    "mount = 'wall'",
    "source_url = 'https://otra.com/x'",
    `dims_mm = '{"w":1,"d":1,"h":1}'`,
  ])("ni con la sesión de un admin: %s", async (set) => {
    await as(w.users.admin);
    const id = (await unox()).rows[0]?.id;
    expect((await change(id, set)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("la etiqueta, las partes y el origen no tienen permiso de cambio para nadie de la app", async () => {
    await as(w.users.admin);
    const id = (await unox()).rows[0]?.id;
    for (const set of [
      "tag = 'file'",
      "component = '{}'",
      "build = '{}'",
      "source_key = 'own:1'",
    ]) {
      expect((await change(id, set)).error?.code, set).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await assume(c, { as: "superuser" });
    expect((await change(id, "tag = 'file', source_key = 'x'")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it("se completan las medidas que faltan, su foto, y se confirma", async () => {
    await as(w.users.architect);
    const id = (await unox({ dims_mm: null })).rows[0]?.id;
    expect((await change(id, `dims_mm = '${DIMS}'`)).rowCount).toBe(1);
    expect((await change(id, `photo_asset_id = '${w.assetA}'`)).rowCount).toBe(1);
    const done = await change(id, `status = 'confirmed', confirmed_by = '${w.users.architect}'`);
    expect(done.rowCount).toBe(1);
  });
});

describe("componentes propios", () => {
  it("el arquitecto los guarda con sus partes; el mismo dos veces es uno", async () => {
    await as(w.users.architect);
    expect((await own()).rows[0]?.tag).toBe("own");
    expect((await own({ tag: "ai" })).error?.code).toBe("23505");
    expect((await own({ tag: "ai", source_key: "own:2" })).rows[0]?.tag).toBe("ai");
  });

  it("se les cambia el nombre, y nada de lo que los hace ser ese", async () => {
    await as(w.users.architect);
    const id = (await own()).rows[0]?.id;
    expect((await change(id, "name = 'Mi repisa'")).rowCount).toBe(1);
    expect((await change(id, `dims_mm = '{"w":1,"d":1,"h":1}'`)).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await change(id, "brand = 'Unox'")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("las partes van con su forma y un tamaño máximo, y solo en lo propio", async () => {
    await as(w.users.architect);
    const big = JSON.stringify({ parts: { a: { name: "x".repeat(70_000) } } });
    for (const component of ["[]", "{}", '{"parts":[]}', "5", big]) {
      expect((await own({ component })).error?.code).toBe(CHECK);
    }
    expect((await own({ build: "[]" })).error?.code).toBe(CHECK);
    expect((await own({ dims_mm: null })).error?.code).toBe(CHECK);
    expect((await unox({ component: '{"parts":{}}' })).error?.code).toBe(CHECK);
  });

  it("quien solo mira no guarda, y otra organización no los ve", async () => {
    await as(w.users.viewer);
    expect((await own()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await as(w.users.architect);
    const id = (await own()).rows[0]?.id;
    expect((await own({ org_id: w.orgB })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const seen = () =>
      attempt(c, "select tag, component from public.catalog_item where id = $1", [id]);
    await as(w.users.viewer);
    expect((await seen()).rows).toHaveLength(1);
    await as(w.users.adminB);
    expect((await seen()).rows).toHaveLength(0);
    // La misma huella en otra organización es otro producto.
    expect((await own({ org_id: w.orgB })).error).toBeUndefined();
  });

  it("un agente sigue guardando borradores, sin poder decir la etiqueta", async () => {
    await assume(c, { as: "agent", orgId: w.orgA });
    const item = "insert into public.catalog_item (org_id, category) values ($1, 'horno')";
    expect((await attempt(c, item, [w.orgA])).error).toBeUndefined();
    const tagged =
      "insert into public.catalog_item (org_id, category, tag) values ($1, 'x', 'file')";
    expect((await attempt(c, tagged, [w.orgA])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
