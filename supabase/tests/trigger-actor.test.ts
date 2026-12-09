import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Disparadores de actor, probados aislados: con superusuario (sin RLS) o con una sesión que sí
// pasa RLS, para que el error venga del disparador y no de la política.
const TRIGGER_DECIDE = /decide su autor: decided_by debe ser auth.uid\(\)/;
const TRIGGER_PENDING = /pendiente: decided_by y decided_at deben ser null/;
const TRIGGER_DRAFT = /un ítem en borrador no tiene confirmed_by/;
const TRIGGER_CODE = "42501";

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

describe("proposal: el disparador exige actor para cualquier estado distinto de pending", () => {
  it("superseded con decided_by de otro usuario lo rechaza el disparador", async () => {
    const r = await attempt(
      c,
      "update public.proposal set status = 'superseded', decided_by = $2 where id = $1",
      [w.proposalA, w.users.admin],
    );
    expect(r.error?.message).toMatch(TRIGGER_DECIDE);
    expect(r.error?.code).toBe(TRIGGER_CODE);
  });

  it("superseded con decided_by null: el architect lo rechaza el disparador (RLS sí lo permite)", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.proposal set status = 'superseded', decided_by = null where id = $1",
      [w.proposalA],
    );
    expect(r.error?.message).toMatch(TRIGGER_DECIDE);
    expect(r.error?.code).toBe(TRIGGER_CODE);
  });

  it("pending con decided_by lo rechaza el disparador", async () => {
    const r = await attempt(c, "update public.proposal set decided_by = $2 where id = $1", [
      w.proposalA,
      w.users.architect,
    ]);
    expect(r.error?.message).toMatch(TRIGGER_PENDING);
    expect(r.error?.code).toBe(TRIGGER_CODE);
  });

  it("pending con decided_at lo rechaza el disparador", async () => {
    const r = await attempt(c, "update public.proposal set decided_at = now() where id = $1", [
      w.proposalA,
    ]);
    expect(r.error?.message).toMatch(TRIGGER_PENDING);
  });
});

describe("catalog_item: confirmed_by debe ser null en borrador", () => {
  it("insertar un borrador con confirmed_by lo rechaza el disparador", async () => {
    const r = await attempt(
      c,
      "insert into public.catalog_item (org_id, category, status, confirmed_by) values ($1, 'horno', 'draft', $2)",
      [w.orgA, w.users.architect],
    );
    expect(r.error?.message).toMatch(TRIGGER_DRAFT);
    expect(r.error?.code).toBe(TRIGGER_CODE);
  });

  it("el operador no pone confirmed_by ajeno en un borrador (lo rechaza el disparador)", async () => {
    const id = (
      await c.query(
        "insert into public.catalog_item (org_id, category) values ($1, 'horno') returning id",
        [w.orgA],
      )
    ).rows[0]?.id as string;
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(c, "update public.catalog_item set confirmed_by = $2 where id = $1", [
      id,
      w.users.architect,
    ]);
    expect(r.error?.message).toMatch(TRIGGER_DRAFT);
    expect(r.error?.code).toBe(TRIGGER_CODE);
  });
});
