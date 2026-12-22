import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

let c: pg.Client;
let w: World;
let creator: string;
let item: string;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  creator = uid();
  item = uid();
  await c.query("insert into auth.users (id, email) values ($1, 'autor@test.invalid')", [creator]);
  await c.query(
    "insert into public.catalog_item (id, org_id, category, created_by) values ($1, $2, 'horno', $3)",
    [item, w.orgA, creator],
  );
  await assume(c, { as: "user", uid: w.users.architect });
  await c.query(
    "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
    [item, w.users.architect],
  );
  await assume(c, { as: "superuser" });
});
afterEach(async () => {
  await c.query("rollback");
});

describe("producto confirmado", () => {
  it("se puede borrar la cuenta de quien lo creó, y el producto queda", async () => {
    expect(
      (await attempt(c, "delete from auth.users where id = $1", [creator])).error,
    ).toBeUndefined();
    const r = await c.query("select status, created_by from public.catalog_item where id = $1", [
      item,
    ]);
    expect(r.rows).toEqual([{ status: "confirmed", created_by: null }]);
  });

  it.each([
    ["otro dato", "brand = 'X'"],
    ["otro dato, vaciando el autor a la vez", "brand = 'X', created_by = null"],
    ["volver a borrador", "status = 'draft', confirmed_by = null, created_by = null"],
  ])("sigue sin poder cambiarse: %s", async (_name, change) => {
    const r = await attempt(c, `update public.catalog_item set ${change} where id = $1`, [item]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("tampoco se le puede poner otro autor", async () => {
    const r = await attempt(c, "update public.catalog_item set created_by = $2 where id = $1", [
      item,
      w.users.admin,
    ]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("licencias y autor", () => {
  const asset = (license: string) =>
    attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, storage_path, sha256, provisional)
       values ($1, 'photo', 'Horno', $2, $3, repeat('a', 64), true)`,
      [w.orgA, license, `${w.orgA}/library/x.jpg`],
    );

  it("el arquitecto registra archivos solo con una licencia de la lista", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await asset("manufacturer")).error).toBeUndefined();
    expect((await asset("inventada")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("un agente crea productos sin autor, y no puede firmar por una persona", async () => {
    const insert = "insert into public.catalog_item (org_id, category) values ($1, 'horno')";
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await attempt(c, insert, [w.orgA])).error).toBeUndefined();
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: w.users.admin }),
    ]);
    expect((await attempt(c, insert, [w.orgA])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("la base entera", () => {
  it("todas las tablas propias tienen RLS", async () => {
    const r = await c.query(
      `select oid::regclass::text as t from pg_class
       where relkind = 'r' and not relrowsecurity
         and relnamespace::regnamespace::text in ('public', 'private', 'levanta')`,
    );
    expect(r.rows).toEqual([]);
  });

  it("no queda ninguna regla sin revisar", async () => {
    const r = await c.query("select conname from pg_constraint where not convalidated");
    expect(r.rows).toEqual([]);
  });
});
