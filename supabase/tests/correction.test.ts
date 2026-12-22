import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, type Outcome, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Correcciones: solo la organización las ve, las anotan architect y admin, y duran un año.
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

const as = (user: string): Promise<void> => assume(c, { as: "user", uid: user });

async function add(
  orgId = w.orgA,
  projectId = w.projectA,
  id = uid(),
): Promise<Outcome & { id: string }> {
  const r = await attempt(
    c,
    `insert into public.correction (id, org_id, project_id, surface, asked, context, agent)
     values ($1, $2, $3, 'plan', '{"transcript":"corre la puerta"}', '{}', '{}')`,
    [id, orgId, projectId],
  );
  return { ...r, id };
}

const settle = (id: string, outcome: string): Promise<Outcome> =>
  attempt(c, "update public.correction set outcome = $2 where id = $1", [id, outcome]);

async function find(id: string): Promise<Record<string, unknown> | undefined> {
  await assume(c, { as: "superuser" });
  return (await c.query("select * from public.correction where id = $1", [id])).rows[0];
}

describe("anotar una corrección", () => {
  it.each(["architect", "admin"] as const)("%s la anota: pendiente y a su nombre", async (role) => {
    await as(w.users[role]);
    const r = await add();
    expect(r.error).toBeUndefined();
    expect(await find(r.id)).toMatchObject({
      user_id: w.users[role],
      outcome: "pending",
      app: "arquiagent",
    });
  });

  it.each(["operator", "viewer", "adminB"] as const)("%s no puede", async (role) => {
    await as(w.users[role]);
    expect((await add()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no acepta el plano de otra organización", async () => {
    await as(w.users.architect);
    expect((await add(w.orgA, w.projectB)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each(["user_id", "at", "outcome", "app"])("%s no se puede escribir", async (column) => {
    const value = {
      user_id: w.users.admin,
      at: "2020-01-01",
      outcome: "accepted",
      app: "arquiagent",
    };
    await as(w.users.architect);
    const r = await attempt(
      c,
      `insert into public.correction (org_id, project_id, surface, asked, context, agent, ${column})
       values ($1, $2, 'plan', '{}', '{}', '{}', $3)`,
      [w.orgA, w.projectA, value[column as keyof typeof value]],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no acepta una fila enorme", async () => {
    await as(w.users.architect);
    const r = await attempt(
      c,
      `insert into public.correction (org_id, project_id, surface, asked, context, agent)
       values ($1, $2, 'plan', jsonb_build_object('t', repeat('a', 262144)), '{}', '{}')`,
      [w.orgA, w.projectA],
    );
    expect(r.error?.code).toBe("23514");
  });
});

describe("cómo terminó", () => {
  let id: string;
  beforeEach(async () => {
    await as(w.users.architect);
    id = (await add()).id;
  });

  it("se anota, y puede cambiar: aceptada y después deshecha", async () => {
    expect((await settle(id, "accepted")).rowCount).toBe(1);
    expect((await settle(id, "undone")).rowCount).toBe(1);
    expect((await find(id))?.outcome).toBe("undone");
  });

  it("no vuelve a quedar pendiente", async () => {
    expect((await settle(id, "pending")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("lo que se pidió no se reescribe", async () => {
    const r = await attempt(c, "update public.correction set asked = '{}' where id = $1", [id]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each(["operator", "viewer", "adminB"] as const)(
    "%s no la cambia ni la borra",
    async (role) => {
      await as(w.users[role]);
      expect((await settle(id, "accepted")).rowCount).toBe(0);
      expect((await attempt(c, "delete from public.correction where id = $1", [id])).rowCount).toBe(
        0,
      );
    },
  );
});

describe("quién las ve y cuánto duran", () => {
  it("la organización las ve; otra, un visitante y un agente, no", async () => {
    await as(w.users.architect);
    await add();
    const count = "select count(*)::int as n from public.correction";
    await as(w.users.viewer);
    expect((await c.query(count)).rows[0].n).toBe(1);
    await as(w.users.adminB);
    expect((await c.query(count)).rows[0].n).toBe(0);
    await assume(c, { as: "anon" });
    expect((await attempt(c, count)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await attempt(c, count)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("al anotar una nueva se borran las de más de un año, solo de esa organización", async () => {
    const [old, recent, other] = [uid(), uid(), uid()];
    await c.query(
      `insert into public.correction (id, org_id, project_id, user_id, at, surface, asked, context, agent)
       values ($1, $4, $5, $6, now() - interval '364 days', 'plan', '{}', '{}', '{}'),
              ($2, $7, $8, $9, now() - interval '364 days', 'plan', '{}', '{}', '{}'),
              ($3, $4, $5, $6, now() - interval '364 days', 'plan', '{}', '{}', '{}')`,
      [
        old,
        other,
        recent,
        w.orgA,
        w.projectA,
        w.users.architect,
        w.orgB,
        w.projectB,
        w.users.adminB,
      ],
    );
    await c.query(
      "update public.correction set at = now() - interval '366 days' where id in ($1, $2)",
      [old, other],
    );
    await as(w.users.architect);
    expect((await add()).error).toBeUndefined();
    expect(await find(old)).toBeUndefined();
    expect(await find(recent)).toBeDefined();
    expect(await find(other)).toBeDefined();
  });

  it("una vencida ya no se lee, aunque nadie anote otra", async () => {
    await as(w.users.architect);
    const { id } = await add();
    await assume(c, { as: "superuser" });
    await c.query("update public.correction set at = now() - interval '366 days' where id = $1", [
      id,
    ]);
    await as(w.users.architect);
    expect((await attempt(c, "select id from public.correction")).rowCount).toBe(0);
  });

  it("el costo no se lee desde la app", async () => {
    await as(w.users.architect);
    await add();
    const r = await attempt(c, "select cost from public.correction");
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("se van con el plano y con la cuenta", async () => {
    const [person, project] = [uid(), uid()];
    await c.query("insert into auth.users (id, email) values ($1, 'x@test.invalid')", [person]);
    await c.query("insert into public.project (id, org_id, name) values ($1, $2, 'X')", [
      project,
      w.orgA,
    ]);
    const rows = [uid(), uid()];
    await c.query(
      `insert into public.correction (id, org_id, project_id, user_id, surface, asked, context, agent)
       values ($1, $3, $4, $5, 'plan', '{}', '{}', '{}'), ($2, $3, $6, $7, 'plan', '{}', '{}', '{}')`,
      [...rows, w.orgA, project, w.users.architect, w.projectA, person],
    );
    await c.query("delete from public.project where id = $1", [project]);
    await c.query("delete from auth.users where id = $1", [person]);
    expect(await find(rows[0]!)).toBeUndefined();
    expect(await find(rows[1]!)).toBeUndefined();
  });
});
