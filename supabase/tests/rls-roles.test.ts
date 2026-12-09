import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Matriz por rol: viewer lee y no escribe ni ve costos; architect escribe planos y decide propuestas;
// operator gestiona proyectos y costos pero no decide ni aprueba; admin gestiona membresías.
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

describe("viewer", () => {
  it("lee los proyectos de su organización", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "select id from public.project where org_id = $1", [w.orgA]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no inserta ni actualiza proyectos", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const insert = await attempt(
      c,
      "insert into public.project (org_id, name, created_by) values ($1, 'X', $2)",
      [w.orgA, w.users.viewer],
    );
    expect(insert.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const update = await attempt(c, "update public.project set name = 'Hackeado' where id = $1", [
      w.projectA,
    ]);
    expect(update.error).toBeUndefined();
    expect(update.rowCount).toBe(0);
  });

  it("no inserta ni actualiza planos", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const insert = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
       values ($1, $2, 'plan', 9, '{}', $3)`,
      [w.orgA, w.projectA, w.users.viewer],
    );
    expect(insert.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const update = await attempt(c, "update public.revision set status = 'ready' where id = $1", [
      w.plan1,
    ]);
    expect(update.rowCount).toBe(0);
  });

  it("no decide propuestas", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "update public.proposal set status = 'accepted' where id = $1", [
      w.proposalA,
    ]);
    expect(r.rowCount).toBe(0);
  });

  it("no ve costos: columna, vistas, cost_ledger ni budget", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const column = await attempt(c, "select cost_usd from public.proposal");
    expect(column.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const renderCost = await attempt(c, "select est_cost_usd from public.render_job");
    expect(renderCost.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const view = await attempt(c, "select * from public.render_job_costs");
    expect(view.rowCount).toBe(0);
    const proposalView = await attempt(c, "select * from public.proposal_costs");
    expect(proposalView.rowCount).toBe(0);
    const ledger = await attempt(c, "select * from public.cost_ledger");
    expect(ledger.rowCount).toBe(0);
    const budget = await attempt(c, "select * from public.budget");
    expect(budget.rowCount).toBe(0);
  });
});

describe("architect", () => {
  it("escribe trazos e intenciones y crea planos en borrador", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const stroke = await attempt(
      c,
      `insert into public.stroke (org_id, project_id, surface, points, created_by)
       values ($1, $2, 'plan', '[[0,0,0.5,0,0]]', $3)`,
      [w.orgA, w.projectA, w.users.architect],
    );
    expect(stroke.error).toBeUndefined();
    const revision = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
       values ($1, $2, 'plan', 3, '{}', $3)`,
      [w.orgA, w.projectA, w.users.architect],
    );
    expect(revision.error).toBeUndefined();
  });

  it("acepta propuestas, pero no crea proyectos ni ve costos", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const decide = await attempt(
      c,
      "update public.proposal set status = 'accepted', decided_by = $2 where id = $1",
      [w.proposalA, w.users.architect],
    );
    expect(decide.rowCount).toBe(1);
    const project = await attempt(
      c,
      "insert into public.project (org_id, name, created_by) values ($1, 'X', $2)",
      [w.orgA, w.users.architect],
    );
    expect(project.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const view = await attempt(c, "select * from public.render_job_costs");
    expect(view.rowCount).toBe(0);
  });
});

describe("operator", () => {
  it("crea proyectos y ve costos por las vistas", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const project = await attempt(
      c,
      "insert into public.project (org_id, name, created_by) values ($1, 'Nuevo', $2)",
      [w.orgA, w.users.operator],
    );
    expect(project.error).toBeUndefined();
    const renderCosts = await attempt(
      c,
      "select est_cost_usd, real_cost_usd from public.render_job_costs",
    );
    expect(renderCosts.rowCount).toBe(1);
    const proposalCosts = await attempt(c, "select cost_usd from public.proposal_costs");
    expect(proposalCosts.rowCount).toBe(1);
    const ledger = await attempt(c, "select usd from public.cost_ledger");
    expect(ledger.rowCount).toBe(1);
    const budget = await attempt(c, "select monthly_cap_usd from public.budget");
    expect(budget.rowCount).toBe(1);
  });

  it("no acepta ni rechaza propuestas, ni aprueba revisiones", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const proposal = await attempt(
      c,
      "update public.proposal set status = 'rejected' where id = $1",
      [w.proposalA],
    );
    expect(proposal.rowCount).toBe(0);
    const approve = await attempt(
      c,
      "update public.revision set status = 'approved' where id = $1",
      [w.plan1],
    );
    expect(approve.rowCount).toBe(0);
  });

  it("no gestiona membresías", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(
      c,
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'viewer')",
      [w.orgA, w.users.viewerB],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("admin", () => {
  it("agrega y cambia membresías de otros usuarios de su organización", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const add = await attempt(
      c,
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'architect')",
      [w.orgA, w.users.viewerB],
    );
    expect(add.error).toBeUndefined();
    expect(add.rowCount).toBe(1);
    const change = await attempt(
      c,
      "update public.membership set role = 'operator' where org_id = $1 and user_id = $2",
      [w.orgA, w.users.viewer],
    );
    expect(change.rowCount).toBe(1);
  });
});

describe("auto-promoción e identidad falsificada", () => {
  it("un viewer no se inserta como admin en su propia organización", async () => {
    await assume(c, { as: "user", uid: w.users.viewerB });
    const r = await attempt(
      c,
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'admin')",
      [w.orgA, w.users.viewerB],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("un admin no cambia su propio rol (lo impide el disparador)", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const r = await attempt(
      c,
      "update public.membership set role = 'viewer' where org_id = $1 and user_id = $2",
      [w.orgA, w.users.admin],
    );
    expect(r.error?.message).toContain("nadie puede");
  });

  it("claims falsificados (user_metadata y app_metadata con admin) no dan permisos", async () => {
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({
        sub: w.users.viewerB,
        role: "authenticated",
        user_metadata: { role: "admin" },
        app_metadata: { role: "admin", org_id: w.orgA },
      }),
    ]);
    await c.query("set local role authenticated");
    const insert = await attempt(
      c,
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'admin')",
      [w.orgA, w.users.viewerB],
    );
    expect(insert.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const project = await attempt(c, "select id from public.project where org_id = $1", [w.orgA]);
    expect(project.rowCount).toBe(0);
  });

  it("un usuario no lee ni edita auth.users (conductual y por grant)", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const select = await attempt(c, "select id from auth.users");
    expect(select.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const update = await attempt(
      c,
      'update auth.users set raw_app_meta_data = \'{"role":"admin"}\' where id = $1',
      [w.users.viewer],
    );
    expect(update.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await c.query("reset role");
    const grants = await c.query(
      "select has_table_privilege('authenticated', 'auth.users', 'UPDATE') as update_ok, has_table_privilege('authenticated', 'auth.users', 'SELECT') as select_ok",
    );
    expect(grants.rows[0]).toEqual({ update_ok: false, select_ok: false });
  });
});

describe("cancelación", () => {
  it("el operador cancela un render en cola, pero no uno ya terminado", async () => {
    await c.query("update public.render_job set status = 'done' where id = $1", [w.renderJobA]);
    await assume(c, { as: "user", uid: w.users.operator });
    const done = await attempt(
      c,
      "update public.render_job set status = 'cancelled' where id = $1",
      [w.renderJobA],
    );
    expect(done.rowCount).toBe(0);
    await c.query("reset role");
    await c.query("update public.render_job set status = 'queued' where id = $1", [w.renderJobA]);
    await assume(c, { as: "user", uid: w.users.operator });
    const queued = await attempt(
      c,
      "update public.render_job set status = 'cancelled' where id = $1",
      [w.renderJobA],
    );
    expect(queued.rowCount).toBe(1);
  });
});
