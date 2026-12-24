import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type pg from "pg";
import { seedWorld, type World } from "./fixtures.ts";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";

// Las cuentas de proveedores: cifradas, y cada persona solo la suya.
let c: pg.Client;
let w: World;
const SITE = "portal.example";
const SEALED = JSON.stringify({ v: 2, iv: "aa", tag: "bb", data: "cc" });
const LOGIN = "https://portal.example/ingreso";
const SAVE =
  "insert into public.supplier_account (org_id, site, login, secret) values ($1, $2, $3, $4)";
const CHECK = "23514";

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  await assume(c, { as: "superuser" });
  await c.query(
    "insert into public.source_allowlist (org_id, domain, purpose, name) values ($1, $2, 'catalog', 'Portal')",
    [w.orgA, SITE],
  );
});
afterEach(async () => {
  await c.query("rollback");
});

const count = async (): Promise<number> =>
  (await attempt(c, "select site from public.supplier_account")).rowCount ?? -1;

it("cada persona guarda, ve, cambia y borra solo la suya", async () => {
  for (const role of ["architect", "admin"] as const) {
    await assume(c, { as: "user", uid: w.users[role] });
    expect((await attempt(c, SAVE, [w.orgA, SITE, LOGIN, SEALED])).error).toBeUndefined();
    expect(await count()).toBe(1);
  }
  // Un admin tampoco toca la del arquitecto.
  await attempt(c, "update public.supplier_account set state = 'ok'");
  await attempt(c, "delete from public.supplier_account");
  await assume(c, { as: "superuser" });
  const { rows } = await c.query("select user_id, state from public.supplier_account");
  expect(rows).toEqual([{ user_id: w.users.architect, state: "new" }]);
});

it("no se guarda a nombre de otra persona, ni en otra organización", async () => {
  await assume(c, { as: "user", uid: w.users.architect });
  const other = await attempt(
    c,
    "insert into public.supplier_account (org_id, user_id, site) values ($1, $2, $3)",
    [w.orgA, w.users.admin, SITE],
  );
  expect(other.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  const { error } = await attempt(c, SAVE, [w.orgB, SITE, LOGIN, SEALED]);
  expect(error?.code).toBe(INSUFFICIENT_PRIVILEGE);
});

it.each(["operator", "viewer"] as const)("%s no las usa", async (role) => {
  await assume(c, { as: "user", uid: w.users[role] });
  const { error } = await attempt(c, SAVE, [w.orgA, SITE, LOGIN, SEALED]);
  expect(error?.code).toBe(INSUFFICIENT_PRIVILEGE);
});

it("ni un visitante, ni los agentes, ni los servicios las leen", async () => {
  for (const role of ["anon", "agent_role", "service_role"]) {
    await assume(c, { as: "superuser" });
    const { rows } = await c.query(
      `select has_table_privilege($1, 'public.supplier_account', 'select, insert, update, delete')
         or has_any_column_privilege($1, 'public.supplier_account', 'select, insert, update') as can`,
      [role],
    );
    expect(rows, role).toEqual([{ can: false }]);
  }
});

it("una clave sin cifrar no entra", async () => {
  await assume(c, { as: "user", uid: w.users.architect });
  for (const secret of [
    '{"user":"a","password":"b"}',
    '{"v":2,"iv":"a","tag":"b","data":"c","password":"d"}',
    '"clave"',
    "null",
  ]) {
    expect((await attempt(c, SAVE, [w.orgA, SITE, LOGIN, secret])).error?.code, secret).toBe(CHECK);
  }
  const http = await attempt(c, SAVE, [w.orgA, SITE, "http://portal.example/", SEALED]);
  expect(http.error?.code).toBe(CHECK);
});

it("sacar la empresa de la lista borra las cuentas de todos", async () => {
  for (const role of ["admin", "architect"] as const) {
    await assume(c, { as: "user", uid: w.users[role] });
    await attempt(c, SAVE, [w.orgA, SITE, LOGIN, SEALED]);
  }
  const gone = await attempt(c, "delete from public.source_allowlist where domain = $1", [SITE]);
  expect(gone.rowCount).toBe(1);
  await assume(c, { as: "superuser" });
  expect(await count()).toBe(0);
});
