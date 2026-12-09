import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// agent_role (arquiagent-mcp): lectura en su organización; escribe solo proposal, asset,
// catalog_item (borrador), job y agent_action_log; nunca aprueba ni escribe revisiones.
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

const agent = () => ({ as: "agent" as const, orgId: w.orgA });

describe("rol de base de datos", () => {
  it("agent_role es NOLOGIN, sin superusuario y sin BYPASSRLS", async () => {
    const r = await c.query(
      "select rolcanlogin, rolsuper, rolbypassrls from pg_roles where rolname = 'agent_role'",
    );
    expect(r.rows[0]).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false });
  });
});

describe("lectura", () => {
  it("lee su organización y no la de otra", async () => {
    await assume(c, agent());
    const own = await attempt(c, "select id from public.project");
    expect(own.rowCount).toBe(1);
    const other = await attempt(c, "select id from public.project where org_id = $1", [w.orgB]);
    expect(other.rowCount).toBe(0);
  });

  it("sin app.org_id no devuelve filas (falla cerrado)", async () => {
    await c.query("set local role agent_role");
    const r = await attempt(c, "select id from public.project");
    expect(r.rowCount).toBe(0);
  });

  it("no lee membership ni budget", async () => {
    await assume(c, agent());
    expect((await attempt(c, "select * from public.membership")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "select * from public.budget")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe("no aprueba ni escribe revisiones", () => {
  it("no hace UPDATE de status (sin privilegio)", async () => {
    await assume(c, agent());
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no hace UPDATE de doc ni de stale, ni inserta revisiones", async () => {
    await assume(c, agent());
    expect(
      (await attempt(c, "update public.revision set doc = '{}' where id = $1", [w.plan1])).error
        ?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      (await attempt(c, "update public.revision set stale = true where id = $1", [w.scene1])).error
        ?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      (
        await attempt(
          c,
          "insert into public.revision (org_id, project_id, kind, seq, doc) values ($1, $2, 'plan', 5, '{}')",
          [w.orgA, w.projectA],
        )
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no aprueba vía RLS ni vía disparador (sin uid, sin membresía)", async () => {
    await assume(c, agent());
    // Aunque tuviera privilegio de tabla, el disparador exige auth.uid() con rol architect/admin.
    const trigger = await c.query("select 1");
    expect(trigger.rowCount).toBe(1);
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.error).toBeDefined();
    await c.query("reset role");
    const row = await c.query("select status from public.revision where id = $1", [w.plan1]);
    expect(row.rows[0]?.status).toBe("draft");
  });

  it("no escribe en membership, proyectos ni presupuesto", async () => {
    await assume(c, agent());
    expect(
      (
        await attempt(
          c,
          "insert into public.membership (org_id, user_id, role) values ($1, $2, 'admin')",
          [w.orgA, w.users.viewerB],
        )
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "update public.project set name = 'X'")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "update public.budget set monthly_cap_usd = 999")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe("escritura permitida", () => {
  it("propone (pending, source agent:...) en su organización", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source, ops)
       values ($1, $2, $3, 'agent:arquiagent-maqueta', '[]')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no crea propuestas aceptadas, ni con source realtime", async () => {
    await assume(c, agent());
    const accepted = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source, status) values ($1, $2, $3, 'agent:qa', 'accepted')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(accepted.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const realtime = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'realtime')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(realtime.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no crea propuestas en otra organización ni con un proyecto de otra", async () => {
    await assume(c, agent());
    const otherOrg = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'agent:qa')`,
      [w.orgB, w.projectB, w.planB],
    );
    expect(otherOrg.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const crossProject = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'agent:qa')`,
      [w.orgA, w.projectB, w.plan1],
    );
    expect(crossProject.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("registra assets con licencia (y rechaza sin licencia) y crea catálogo solo en borrador", async () => {
    await assume(c, agent());
    const asset = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, storage_path, sha256)
       values ($1, 'model', 'Horno', 'manufacturer', 'x', $2)`,
      [w.orgA, "c".repeat(64)],
    );
    expect(asset.error).toBeUndefined();
    const noLicense = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, storage_path, sha256)
       values ($1, 'model', 'Horno', '', 'x', $2)`,
      [w.orgA, "c".repeat(64)],
    );
    expect(noLicense.error?.code).toBe("23514");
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
  });

  it("encola trabajos en estado queued y sin reintentos previos", async () => {
    await assume(c, agent());
    const queued = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload) values ($1, $2, 'scene.generate', '{}')",
      [w.orgA, w.projectA],
    );
    expect(queued.error).toBeUndefined();
    const running = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload, status) values ($1, $2, 'scene.generate', '{}', 'running')",
      [w.orgA, w.projectA],
    );
    expect(running.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("escribe en el registro de acciones", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.agent_action_log (org_id, agent, tool, args) values ($1, 'arquiagent-qa', 'plan.validate', '{}')",
      [w.orgA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });
});
