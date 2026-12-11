import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Columnas sensibles de job y agent_task (payload, result, error, input, progress, raven_session, cost_usd).
// Un viewer no las lee ni por tabla ni por vista; architect, operator y admin sí, según su alcance.
let c: pg.Client;
let w: World;
let jobId: string;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  const r = await c.query(
    `insert into public.job (org_id, project_id, type, payload, result, error)
     values ($1, $2, 'scene.generate', '{"secret_hint":"p"}', '{"out":"r"}', 'fallo interno')
     returning id`,
    [w.orgA, w.projectA],
  );
  jobId = r.rows[0]?.id as string;
});
afterEach(async () => {
  await c.query("rollback");
});

describe("viewer no lee columnas sensibles de job", () => {
  it.each(["payload", "result", "error"])("por tabla: %s da permiso denegado", async (column) => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, `select ${column} from public.job where id = $1`, [jobId]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("por tabla: select * da permiso denegado", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "select * from public.job");
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("por vista job_details: 0 filas", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "select payload, result, error from public.job_details");
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
  });

  it("sí lee columnas seguras de job (estado y tipo)", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "select id, type, status from public.job where id = $1", [jobId]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });
});

describe("viewer no lee columnas sensibles de agent_task", () => {
  it.each(["input", "progress", "raven_session", "cost_usd"])(
    "por tabla: %s da permiso denegado",
    async (column) => {
      await assume(c, { as: "user", uid: w.users.viewer });
      const r = await attempt(c, `select ${column} from public.agent_task where id = $1`, [
        w.agentTaskA,
      ]);
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it("por vista agent_task_details y agent_task_costs: 0 filas", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    expect(
      (await attempt(c, "select progress, input from public.agent_task_details")).rowCount,
    ).toBe(0);
    expect((await attempt(c, "select cost_usd from public.agent_task_costs")).rowCount).toBe(0);
  });

  it("sí lee columnas seguras de agent_task", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "select id, agent, status from public.agent_task where id = $1", [
      w.agentTaskA,
    ]);
    expect(r.rowCount).toBe(1);
  });
});

describe("architect, operator y admin leen detalle según su alcance", () => {
  it.each([
    ["architect", "architect"],
    ["operator", "operator"],
    ["admin", "admin"],
  ] as const)("%s lee job_details y agent_task_details de su organización", async (_label, key) => {
    await assume(c, { as: "user", uid: w.users[key] });
    const job = await attempt(
      c,
      "select payload, result, error from public.job_details where id = $1",
      [jobId],
    );
    expect(job.rowCount).toBe(1);
    expect(job.rows[0]?.error).toBe("fallo interno");
    const task = await attempt(
      c,
      "select progress, input, raven_session from public.agent_task_details where id = $1",
      [w.agentTaskA],
    );
    expect(task.rowCount).toBe(1);
  });

  it("admin de otra organización no lee detalle de A", async () => {
    await assume(c, { as: "user", uid: w.users.adminB });
    expect(
      (await attempt(c, "select payload from public.job_details where id = $1", [jobId])).rowCount,
    ).toBe(0);
    expect(
      (
        await attempt(c, "select progress from public.agent_task_details where id = $1", [
          w.agentTaskA,
        ])
      ).rowCount,
    ).toBe(0);
  });
});
