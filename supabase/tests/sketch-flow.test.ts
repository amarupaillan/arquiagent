import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, type Outcome, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// D51: el arquitecto crea planos, la lectura se guarda como propuesta pendiente con su sesión y lo
// que le enseña a la IA queda en learned_note.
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

const newProject = (orgId: string, createdBy: string): Promise<Outcome> =>
  attempt(c, "insert into public.project (org_id, name, created_by) values ($1, 'Cocina', $2)", [
    orgId,
    createdBy,
  ]);

describe("crear planos", () => {
  it("el arquitecto crea un plano en su organización", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await newProject(w.orgA, w.users.architect)).error).toBeUndefined();
  });

  it("no lo crea a nombre de otro ni en otra organización", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await newProject(w.orgA, w.users.admin)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await newProject(w.orgB, w.users.architect)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ["client_name", "Restorán Las Lomas"],
    ["address", "Las Lomas 123"],
    ["phase", "entregado"],
  ])("no les pone %s: eso es del operador (D34)", async (column, value) => {
    const insert = (createdBy: string): Promise<Outcome> =>
      attempt(
        c,
        `insert into public.project (org_id, name, created_by, ${column}) values ($1, 'Cocina', $2, $3)`,
        [w.orgA, createdBy, value],
      );
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await insert(w.users.architect)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "user", uid: w.users.operator });
    expect((await insert(w.users.operator)).error).toBeUndefined();
  });

  it("un viewer sigue sin crear planos", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await newProject(w.orgA, w.users.viewer)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

async function intentOf(author: string, revisionId: string): Promise<string> {
  const id = uid();
  await c.query(
    `insert into public.intent (id, org_id, project_id, revision_id, surface, transcript, created_by)
     values ($1, $2, $3, $4, 'plan', 'corre la puerta', $5)`,
    [id, w.orgA, w.projectA, revisionId, author],
  );
  return id;
}

const propose = (over: Record<string, unknown> = {}): Promise<Outcome> => {
  const row: Record<string, unknown> = {
    org_id: w.orgA,
    project_id: w.projectA,
    revision_id: w.plan1,
    source: "sketch",
    ops: "[]",
    reading: "Corrí la puerta",
    details: '{"questions": []}',
    model: "modelo-prueba",
    latency_ms: 900,
    ...over,
  };
  const keys = Object.keys(row);
  return attempt(
    c,
    `insert into public.proposal (${keys.join(", ")})
     values (${keys.map((_, index) => `$${index + 1}`).join(", ")}) returning id, status`,
    Object.values(row),
  );
};

describe("propuesta de lectura", () => {
  it.each(["architect", "admin"] as const)("%s guarda la respuesta a su mensaje", async (role) => {
    const intent = await intentOf(w.users[role], w.plan1);
    await assume(c, { as: "user", uid: w.users[role] });
    const r = await propose({ intent_id: intent });
    expect(r.error).toBeUndefined();
    expect(r.rows[0]?.status).toBe("pending");
  });

  it.each(["operator", "viewer"] as const)("%s no guarda propuestas", async (role) => {
    const intent = await intentOf(w.users[role], w.plan1);
    await assume(c, { as: "user", uid: w.users[role] });
    expect((await propose({ intent_id: intent })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no acepta una propuesta sin mensaje, de un mensaje ajeno o de otra versión", async () => {
    const other = await intentOf(w.users.admin, w.plan1);
    const otherVersion = await intentOf(w.users.architect, w.plan2);
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await propose()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await propose({ intent_id: other })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await propose({ intent_id: otherVersion })).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no se hace pasar por un agente ni por otra fuente", async () => {
    const intent = await intentOf(w.users.architect, w.plan1);
    await assume(c, { as: "user", uid: w.users.architect });
    for (const source of ["realtime", "agent:arquiagent-plano"]) {
      const r = await propose({ intent_id: intent, source });
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it.each([
    ["status", "accepted"],
    ["final_ops", "[]"],
    ["cost_usd", 1],
  ])("no puede fijar %s al crearla", async (column, value) => {
    const intent = await intentOf(w.users.architect, w.plan1);
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await propose({ intent_id: intent, [column]: value });
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("details debe ser un objeto", async () => {
    const intent = await intentOf(w.users.architect, w.plan1);
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await propose({ intent_id: intent, details: "[]" })).error?.code).toBe("23514");
  });

  it("los miembros leen details; el costo sigue oculto", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await attempt(c, "select details from public.proposal")).rowCount).toBe(1);
    expect((await attempt(c, "select cost_usd from public.proposal")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe("learned_note", () => {
  const learn = (orgId: string, author: string, text = "Mis muros son de 20"): Promise<Outcome> =>
    attempt(
      c,
      "insert into public.learned_note (org_id, text, created_by) values ($1, $2, $3) returning id",
      [orgId, text, author],
    );

  it("el arquitecto guarda, lee y borra lo que enseñó", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const saved = await learn(w.orgA, w.users.architect);
    expect(saved.error).toBeUndefined();
    expect((await attempt(c, "select text from public.learned_note")).rowCount).toBe(1);
    const gone = await attempt(c, "delete from public.learned_note where id = $1", [
      saved.rows[0]?.id,
    ]);
    expect(gone.rowCount).toBe(1);
  });

  it("no la firma otro, no va a otra organización y no puede venir vacía o muy larga", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await learn(w.orgA, w.users.admin)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await learn(w.orgB, w.users.architect)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await learn(w.orgA, w.users.architect, "  ")).error?.code).toBe("23514");
    expect((await learn(w.orgA, w.users.architect, "x".repeat(241))).error?.code).toBe("23514");
  });

  it("otra organización no la ve ni la borra, y anon no llega", async () => {
    await c.query("insert into public.learned_note (org_id, text) values ($1, 'Secreto de A')", [
      w.orgA,
    ]);
    await assume(c, { as: "user", uid: w.users.adminB });
    expect((await attempt(c, "select id from public.learned_note")).rowCount).toBe(0);
    expect((await attempt(c, "delete from public.learned_note")).rowCount).toBe(0);
    await assume(c, { as: "anon" });
    expect((await attempt(c, "select id from public.learned_note")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it.each(["operator", "viewer"] as const)("%s la lee, pero no escribe ni borra", async (role) => {
    await c.query("insert into public.learned_note (org_id, text) values ($1, 'Nota')", [w.orgA]);
    await assume(c, { as: "user", uid: w.users[role] });
    expect((await attempt(c, "select id from public.learned_note")).rowCount).toBe(1);
    expect((await learn(w.orgA, w.users[role])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "delete from public.learned_note")).rowCount).toBe(0);
  });
});
