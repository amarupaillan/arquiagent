import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// anon no lee nada. Otra organización no lee ni escribe (tablas y Storage).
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

const TABLES = [
  "org",
  "membership",
  "project",
  "revision",
  "stroke",
  "intent",
  "proposal",
  "asset",
  "catalog_item",
  "source_allowlist",
  "job",
  "agent_task",
  "agent_action_log",
  "render_batch",
  "render_job",
  "cost_ledger",
  "budget",
];

describe("anon", () => {
  it.each(TABLES)("no lee public.%s", async (table) => {
    await assume(c, { as: "anon" });
    const r = await attempt(c, `select * from public.${table}`);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no lee las vistas de costos", async () => {
    await assume(c, { as: "anon" });
    const r = await attempt(c, "select * from public.render_job_costs");
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no lee Storage (sin filas)", async () => {
    await assume(c, { as: "anon" });
    const r = await attempt(c, "select name from storage.objects");
    expect(r.rowCount).toBe(0);
  });
});

describe("otra organización", () => {
  it("admin de B no lee proyectos, planos ni propuestas de A", async () => {
    await assume(c, { as: "user", uid: w.users.adminB });
    const project = await attempt(c, "select id from public.project where org_id = $1", [w.orgA]);
    expect(project.rowCount).toBe(0);
    const revision = await attempt(c, "select id from public.revision where org_id = $1", [w.orgA]);
    expect(revision.rowCount).toBe(0);
    const proposal = await attempt(c, "select id from public.proposal where org_id = $1", [w.orgA]);
    expect(proposal.rowCount).toBe(0);
    const assets = await attempt(c, "select id from public.asset where org_id = $1", [w.orgA]);
    expect(assets.rowCount).toBe(0);
  });

  it("admin de B no escribe en A (actualizar, insertar proyecto o plano)", async () => {
    await assume(c, { as: "user", uid: w.users.adminB });
    const update = await attempt(c, "update public.project set name = 'X' where id = $1", [
      w.projectA,
    ]);
    expect(update.rowCount).toBe(0);
    const insert = await attempt(
      c,
      "insert into public.project (org_id, name, created_by) values ($1, 'X', $2)",
      [w.orgA, w.users.adminB],
    );
    expect(insert.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const revision = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
       values ($1, $2, 'plan', 7, '{}', $3)`,
      [w.orgA, w.projectA, w.users.adminB],
    );
    expect(revision.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("viewer de B no ve nada de A aunque conozca los ids", async () => {
    await assume(c, { as: "user", uid: w.users.viewerB });
    const r = await attempt(c, "select id from public.revision where id = $1", [w.plan1]);
    expect(r.rowCount).toBe(0);
  });

  it("un proyecto de B no se puede enlazar desde A (trigger de organización)", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      `insert into public.stroke (org_id, project_id, surface, points, created_by)
       values ($1, $2, 'plan', '[]', $3)`,
      [w.orgA, w.projectB, w.users.architect],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
