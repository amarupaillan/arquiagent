import { beforeEach, describe, expect, it, vi } from "vitest";

import { openQuestion, startsNew } from "../components/plan/answers";
import type { Member } from "../lib/auth/session";
import { isWorking, jobOf } from "../lib/plans/jobs";
import { viewOf } from "../lib/plans/state";
import { createPlan, type Db, loadPlan, type PlanSnapshot, sendMessage } from "../lib/plans/store";
import type { SketchAi } from "../lib/sketch/read";
import { FakeDb } from "./fake-db";
import { PLAN_VIEW } from "./understand/fixture";

/**
 * D53 de punta a punta, con el croquis de e2e/sketch.spec.ts: la app pregunta sola hacia dónde abre la
 * puerta, y con esa pregunta abierta un pedido nuevo igual tiene que dar por buena la propuesta.
 */
const fake = vi.hoisted(() => ({
  db: null as unknown,
  generateObject: null as SketchAi["generateObject"] | null,
}));
const ana: Member = {
  userId: "ana",
  orgId: "org",
  role: "architect",
  email: undefined,
  displayName: null,
};
vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => (fake.db as FakeDb).as("ana"),
}));
vi.mock("../lib/plans/ai", () => ({
  sketchAi: () => ({ ai: { generateObject: fake.generateObject }, model: "modelo", effort: "low" }),
}));
vi.mock("../lib/understand/ai", () => ({ commandAi: () => null }));
vi.mock("../lib/library/store", () => ({ listProducts: async () => [] }));
vi.mock("../lib/plans/api", async () => {
  const { jsonError } = await import("../lib/http");
  const { PlanError } = await import("../lib/plans/errors");
  return {
    planIdOrThrow: (id: string) => id,
    withDrawer: (handler: (context: object) => Promise<Response>) =>
      handler({ db: (fake.db as FakeDb).as("ana"), member: ana }).catch((error: unknown) => {
        if (error instanceof PlanError) return jsonError(error.status, error.code, error.message);
        throw error;
      }),
  };
});
const { POST } = await import("../app/api/planos/[id]/orden/route.ts");

const wall = (id: string, a: [number, number], b: [number, number]) => ({
  op: "wall.add",
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 150,
  kind: "existing",
});
const SKETCH = [
  wall("w1", [-75, -75], [5275, -75]),
  wall("w2", [5275, -75], [5275, 3875]),
  wall("w3", [-75, 3875], [5275, 3875]),
  wall("w4", [-75, -75], [-75, 3875]),
  { op: "opening.add", id: "p1", wall_id: "w3", offset: 675, width: 900, type: "door" },
];
const reply = (ops: unknown[]) => ({
  output: {
    understood: "Listo.",
    ops,
    measurements: [],
    assumptions: [],
    questions: [],
    lessons: [],
  },
  model: "modelo",
});

let base: FakeDb;
let planId: string;
const db = (): Db => base.as("ana") as unknown as Db;
const plan = async (): Promise<PlanSnapshot> => (await loadPlan(db(), planId, "org"))!;
const seenNow = async (): Promise<string> => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};
const settled = () =>
  vi.waitFor(() => expect(isWorking(jobOf(planId))).toBe(false), { interval: 1 });
/** Dónde está la puerta en cada versión guardada. */
const doors = () =>
  base.tables.revision.map(
    (row) => (row.doc as { openings?: { p1?: { offset: number } } }).openings?.p1?.offset,
  );
const order = async (said: string, seen: string, more: object = {}) => {
  const response = await POST(
    new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({ said, selected: [], view: PLAN_VIEW, seen, ...more }),
    }),
    { params: Promise.resolve({ id: planId }) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};
/** Lo mismo que hace la pantalla al mandar una frase a la IA completa. */
const say = async (said: string): Promise<void> => {
  const now = await plan();
  const fresh = startsNew(said, now.messages, {
    doc: now.doc as never,
    view: PLAN_VIEW,
    picked: [],
  });
  const answers = fresh ? null : openQuestion(now.messages);
  await sendMessage(db(), ana, planId, { said, photo: null, seen: await seenNow(), answers });
  await settled();
};

beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "publica");
  base = new FakeDb();
  fake.db = base;
  fake.generateObject = async () => reply(SKETCH);
  planId = await createPlan(db(), ana, "Cocina");
  await sendMessage(db(), ana, planId, { said: "la cocina", photo: null, seen: null });
  await settled();
  fake.generateObject = async () => reply([]);
});

describe("seguir corrigiendo da por buena la propuesta (D53)", () => {
  it("el croquis queda pendiente y con una pregunta abierta que puso la app", async () => {
    const now = await plan();
    expect(doors()).toEqual([undefined]);
    expect(now.pendingId).not.toBeNull();
    expect(openQuestion(now.messages)).toBe(now.pendingId);
  });

  it("un pedido nuevo que lee la IA guarda lo anterior", async () => {
    await say("corre la puerta");
    expect(doors()).toEqual([undefined, 675]);
  });

  it("contestar la pregunta no guarda nada", async () => {
    await say("hacia la calle");
    expect(doors()).toEqual([undefined]);
    expect((await plan()).pendingId).not.toBeNull();
  });

  it("un pedido que entienden las reglas guarda lo anterior", async () => {
    const { body } = await order("corre la puerta 50 cm a la derecha", await seenNow());
    expect(body).toMatchObject({ kind: "proposed" });
    expect(doors()).toEqual([undefined, 675]);
  });

  it("si las reglas preguntan algo, lo anterior ya quedó guardado y se puede seguir", async () => {
    const { body } = await order("bota el muro", await seenNow());
    expect(body).toMatchObject({ kind: "question", seen: await seenNow() });
    expect(doors()).toEqual([undefined, 675]);
    expect((await plan()).pendingId).toBeNull();
  });

  it("dos toques seguidos crean una sola versión", async () => {
    const seen = await seenNow();
    const both = await Promise.all([order("bota el muro", seen), order("bota el muro", seen)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    // Lo aceptado sigue siendo lo que tenía en pantalla: repetirlo sirve, y no guarda otra.
    expect((await order("bota el muro", seen)).status).toBe(200);
    expect(doors()).toEqual([undefined, 675]);
  });

  it("una pantalla atrasada no guarda nada", async () => {
    const old = viewOf((await plan()).current!.id, null);
    expect((await order("bota el muro", old)).status).toBe(409);
    expect(doors()).toEqual([undefined]);
  });
});
