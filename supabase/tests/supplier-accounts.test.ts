import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Cuentas de proveedores: una prueba por cada "no puede" de docs/partes/libreria-cuentas.md.
let c: pg.Client;
let w: World;
let account: string;

const SITE = "example.com";
const CHECK = "23514";
const TABLES = ["supplier_account", "supplier_account_secret", "supplier_account_log"];

const as = (uid: string) => assume(c, { as: "user", uid });
const server = () => assume(c, { as: "service_role" });
const code = async (sql: string, values: unknown[] = []): Promise<string | undefined> =>
  (await attempt(c, sql, values)).error?.code;
const count = async (sql: string): Promise<number> => (await attempt(c, sql)).rowCount;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  await server();
  const made = await c.query(
    "insert into public.supplier_account (org_id, site) values ($1, $2) returning id",
    [w.orgA, SITE],
  );
  account = String(made.rows[0]?.id);
  await c.query("insert into public.supplier_account_secret (account_id, sealed) values ($1, $2)", [
    account,
    "c".repeat(60),
  ]);
  await c.query(
    "insert into public.supplier_account_log (org_id, site, event, user_id) values ($1, $2, 'saved', $3)",
    [w.orgA, SITE, w.users.viewer],
  );
});
afterEach(async () => {
  await c.query("rollback");
});

describe("quién ve una cuenta", () => {
  it("la ven, con su registro, el arquitecto y el administrador; nadie más", async () => {
    for (const [user, seen] of [
      [w.users.architect, 1],
      [w.users.admin, 1],
      [w.users.operator, 0],
      [w.users.viewer, 0],
      [w.users.adminB, 0],
    ] as const) {
      await as(user);
      expect(await count("select id from public.supplier_account")).toBe(seen);
      expect(await count("select id from public.supplier_account_log")).toBe(seen);
    }
  });

  it("sin sesión, o como agente, no se llega a ninguna de las tres tablas", async () => {
    for (const who of [{ as: "anon" }, { as: "agent", orgId: w.orgA }] as const) {
      await assume(c, { as: "superuser" });
      await assume(c, who);
      for (const table of TABLES) {
        expect(await code(`select 1 from public.${table}`), table).toBe(INSUFFICIENT_PRIVILEGE);
      }
    }
  });

  it("la clave no la lee ninguna persona, tampoco quien la puso", async () => {
    for (const user of [w.users.architect, w.users.admin, w.users.adminB]) {
      await as(user);
      expect(await code("select sealed from public.supplier_account_secret")).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    }
  });
});

describe("quién escribe", () => {
  it("ninguna persona escribe directo en la base, ni el administrador", async () => {
    await as(w.users.admin);
    for (const sql of [
      `insert into public.supplier_account (org_id, site) values ('${w.orgA}', 'otro.com')`,
      "update public.supplier_account set state = 'ok'",
      "update public.supplier_account set login_url = 'https://otro.com'",
      "update public.supplier_account set terms_at = now()",
      "delete from public.supplier_account",
      "delete from public.supplier_account_secret",
      `insert into public.supplier_account_log (org_id, site, event) values ('${w.orgA}', 'x.cl', 'ok')`,
    ]) {
      expect(await code(sql), sql).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("el sitio no lo cambia ni el servidor, y el registro no se corrige ni se borra", async () => {
    await server();
    for (const sql of [
      "update public.supplier_account set site = 'otro.com'",
      `update public.supplier_account set org_id = '${w.orgB}'`,
      "update public.supplier_account_log set event = 'ok'",
      "delete from public.supplier_account_log",
    ]) {
      expect(await code(sql), sql).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("se puede anotar que la clave se mandó y no se supo si entró", async () => {
    await server();
    expect(await count("update public.supplier_account set state = 'tried'")).toBe(1);
    expect(await code("update public.supplier_account set state = 'otro'")).toBe(CHECK);
  });

  it("la página de ingreso va por https, y no hay permiso escrito sin quien lo confirme", async () => {
    await server();
    expect(await code("update public.supplier_account set login_url = 'http://example.com'")).toBe(
      CHECK,
    );
    expect(
      await code("update public.supplier_account set permission_note = 'correo de Ana Soto'"),
    ).toBe(CHECK);
    expect(
      await count(
        `update public.supplier_account set permission_note = 'correo de Ana Soto', terms_at = now()`,
      ),
    ).toBe(1);
  });
});

it("quitar la clave deja el registro, y borrar a una persona solo saca su nombre", async () => {
  await server();
  expect(
    await count(`delete from public.supplier_account_secret where account_id = '${account}'`),
  ).toBe(1);
  await assume(c, { as: "superuser" });
  await c.query("delete from auth.users where id = $1", [w.users.viewer]);
  const left = await c.query("select event, user_id from public.supplier_account_log");
  expect(left.rows).toEqual([{ event: "saved", user_id: null }]);
});
