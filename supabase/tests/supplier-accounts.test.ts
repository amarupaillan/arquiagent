import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Cuentas de proveedores: una prueba por cada "no puede" de docs/partes/libreria-cuentas.md.
let c: pg.Client;
let w: World;
let account: string;

const SITE = "portal.example.com";
const CHECK = "23514";
const SEALED = "c".repeat(60);

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  await as(w.users.architect);
  const made = await attempt(
    c,
    "insert into public.supplier_account (org_id, site) values ($1, $2) returning id",
    [w.orgA, SITE],
  );
  expect(made.error).toBeUndefined();
  account = String(made.rows[0]?.id);
  await assume(c, { as: "service_role" });
  const kept = await attempt(
    c,
    "insert into public.supplier_account_secret (account_id, sealed, key_id) values ($1, $2, $3)",
    [account, SEALED, "0123456789abcdef"],
  );
  expect(kept.error).toBeUndefined();
});
afterEach(async () => {
  await c.query("rollback");
});

const as = (uid: string) => assume(c, { as: "user", uid });
const count = async (sql: string): Promise<number> => (await attempt(c, sql)).rowCount;

describe("quién ve y cambia una cuenta", () => {
  it("la ven el arquitecto y el administrador; nadie más", async () => {
    for (const [user, seen] of [
      [w.users.architect, 1],
      [w.users.admin, 1],
      [w.users.operator, 0],
      [w.users.viewer, 0],
      [w.users.adminB, 0],
    ] as const) {
      await as(user);
      expect(await count("select id from public.supplier_account")).toBe(seen);
    }
    await assume(c, { as: "anon" });
    expect((await attempt(c, "select id from public.supplier_account")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    await assume(c, { as: "superuser" });
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await attempt(c, "select id from public.supplier_account")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it("quien solo mira, el operador y otra organización no la crean", async () => {
    for (const user of [w.users.viewer, w.users.operator, w.users.adminB]) {
      await as(user);
      const made = await attempt(
        c,
        "insert into public.supplier_account (org_id, site) values ($1, 'otro.example.com')",
        [w.orgA],
      );
      expect(made.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("la persona no escribe el estado, la visita en curso ni quién revisó", async () => {
    await as(w.users.admin);
    for (const change of [
      "status = 'connected'",
      "busy_since = null",
      "terms_by = null",
      "terms_at = now()",
      "site = 'otro.example.com'",
    ]) {
      const r = await attempt(c, `update public.supplier_account set ${change}`);
      expect(r.error?.code, change).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("el sitio no se cambia ni como dueño de la base", async () => {
    await assume(c, { as: "superuser" });
    const r = await attempt(c, "update public.supplier_account set site = 'otro.example.com'");
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("términos", () => {
  it("permitir exige el enlace, y la base anota quién y cuándo", async () => {
    await as(w.users.architect);
    const bare = await attempt(c, "update public.supplier_account set terms = 'allowed'");
    expect(bare.error?.code).toBe(CHECK);
    const done = await attempt(
      c,
      `update public.supplier_account set terms = 'allowed', terms_url = 'https://example.com/terms'
       returning terms_by, terms_at`,
    );
    expect(done.rows[0]?.terms_by).toBe(w.users.architect);
    expect(done.rows[0]?.terms_at).not.toBeNull();
  });
});

describe("la clave", () => {
  it("ninguna persona ni agente la lee, tampoco quien la puso", async () => {
    for (const user of [w.users.architect, w.users.admin, w.users.adminB]) {
      await as(user);
      const r = await attempt(c, "select sealed from public.supplier_account_secret");
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await assume(c, { as: "superuser" });
    await assume(c, { as: "agent", orgId: w.orgA });
    const r = await attempt(c, "select sealed from public.supplier_account_secret");
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("desconectar borra la clave y conserva el registro", async () => {
    await assume(c, { as: "service_role" });
    await c.query(
      `insert into public.supplier_account_log (org_id, site, event, user_id)
       values ($1, $2, 'saved', $3)`,
      [w.orgA, SITE, w.users.architect],
    );
    await as(w.users.architect);
    const gone = await attempt(c, "delete from public.supplier_account where id = $1", [account]);
    expect(gone.rowCount).toBe(1);
    expect(await count("select id from public.supplier_account_log")).toBe(1);
    await assume(c, { as: "service_role" });
    expect(await count("select account_id from public.supplier_account_secret")).toBe(0);
  });
});

describe("visitas y registro", () => {
  it("de dos pedidos a la vez entra uno", async () => {
    await assume(c, { as: "service_role" });
    const claim = `update public.supplier_account set busy_since = now()
      where id = '${account}' and busy_since is null returning id`;
    expect(await count(claim)).toBe(1);
    expect(await count(claim)).toBe(0);
  });

  it("el registro no lo cambia ni lo borra nadie de la app, y borrar una cuenta de persona solo la vacía", async () => {
    await assume(c, { as: "service_role" });
    await c.query(
      `insert into public.supplier_account_log (org_id, site, event, user_id)
       values ($1, $2, 'visited', $3)`,
      [w.orgA, SITE, w.users.viewer],
    );
    for (const sql of [
      "update public.supplier_account_log set event = 'failed'",
      "delete from public.supplier_account_log",
    ]) {
      expect((await attempt(c, sql)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await as(w.users.architect);
    const own = await attempt(
      c,
      "insert into public.supplier_account_log (org_id, site, event) values ($1, 'x.cl', 'saved')",
      [w.orgA],
    );
    expect(own.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "superuser" });
    expect(
      (await attempt(c, "delete from auth.users where id = $1", [w.users.viewer])).error,
    ).toBeUndefined();
    const left = await c.query("select user_id from public.supplier_account_log");
    expect(left.rows).toEqual([{ user_id: null }]);
  });
});
