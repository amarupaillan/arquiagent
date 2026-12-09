import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Catálogo (operator borrador, architect confirma, confirmado inmutable), tope de lote y propuestas decididas.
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

async function draftItem(): Promise<string> {
  const r = await c.query(
    "insert into public.catalog_item (org_id, category) values ($1, 'horno') returning id",
    [w.orgA],
  );
  return r.rows[0]?.id as string;
}

describe("catálogo", () => {
  it("el operador solo inserta borradores, sin confirmar", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const draft = await attempt(
      c,
      "insert into public.catalog_item (org_id, category) values ($1, 'horno')",
      [w.orgA],
    );
    expect(draft.error).toBeUndefined();
    const confirmed = await attempt(
      c,
      "insert into public.catalog_item (org_id, category, status) values ($1, 'horno', 'confirmed')",
      [w.orgA],
    );
    expect(confirmed.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const withConfirmer = await attempt(
      c,
      "insert into public.catalog_item (org_id, category, confirmed_by) values ($1, 'horno', $2)",
      [w.orgA, w.users.operator],
    );
    expect(withConfirmer.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el operador no confirma un borrador", async () => {
    const id = await draftItem();
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(
      c,
      "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
      [id, w.users.operator],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el architect confirma con su propio uid", async () => {
    const id = await draftItem();
    await assume(c, { as: "user", uid: w.users.architect });
    const other = await attempt(
      c,
      "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
      [id, w.users.admin],
    );
    expect(other.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const own = await attempt(
      c,
      "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
      [id, w.users.architect],
    );
    expect(own.error).toBeUndefined();
    expect(own.rowCount).toBe(1);
  });

  it("un ítem confirmado es inmutable, incluso para el architect que lo confirmó", async () => {
    const r0 = await c.query(
      "insert into public.catalog_item (org_id, category) values ($1, 'horno') returning id",
      [w.orgA],
    );
    const id = r0.rows[0]?.id as string;
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(
      c,
      "update public.catalog_item set status = 'confirmed', confirmed_by = $2 where id = $1",
      [id, w.users.architect],
    );
    const r = await attempt(c, "update public.catalog_item set model = 'otro' where id = $1", [id]);
    expect(r.error?.message).toMatch(/inmutable/);
  });
});

describe("tope de lote", () => {
  it("el operador sube el tope mientras el lote está en cola", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(c, "update public.render_batch set cap_usd = 20 where id = $1", [
      w.renderBatchA,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no sube el tope de un lote que ya no está en cola", async () => {
    await c.query("update public.render_batch set status = 'running' where id = $1", [
      w.renderBatchA,
    ]);
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(c, "update public.render_batch set cap_usd = 20 where id = $1", [
      w.renderBatchA,
    ]);
    expect(r.error?.message).toMatch(/tope de un lote/);
  });

  it("bajar el tope sí está permitido aunque esté en ejecución", async () => {
    await c.query("update public.render_batch set status = 'running' where id = $1", [
      w.renderBatchA,
    ]);
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(c, "update public.render_batch set cap_usd = 5 where id = $1", [
      w.renderBatchA,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });
});

describe("propuestas decididas", () => {
  it("una propuesta aceptada no vuelve a cambiar", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const accept = await attempt(
      c,
      "update public.proposal set status = 'accepted', decided_by = $2 where id = $1",
      [w.proposalA, w.users.architect],
    );
    expect(accept.rowCount).toBe(1);
    const again = await attempt(c, "update public.proposal set status = 'rejected' where id = $1", [
      w.proposalA,
    ]);
    expect(again.error?.message).toMatch(/ya fue decidida/);
  });
});

describe("actor de decisión (decided_by y decided_at)", () => {
  it("el architect no decide con decided_by null", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.proposal set status = 'accepted', decided_by = null where id = $1",
      [w.proposalA],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el architect no decide con decided_by de otro usuario", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.proposal set status = 'rejected', decided_by = $2 where id = $1",
      [w.proposalA, w.users.admin],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("decided_at lo fija el disparador, no el cliente", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.proposal set status = 'accepted', decided_by = $2, decided_at = '2000-01-01' where id = $1 returning decided_at",
      [w.proposalA, w.users.architect],
    );
    expect(r.error).toBeUndefined();
    expect(new Date(String(r.rows[0]?.decided_at)).getFullYear()).toBeGreaterThanOrEqual(2026);
  });
});
