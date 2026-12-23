import type * as Adapter from "@arquiagent/ai-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { viewOf } from "../../../lib/plans/state.ts";
import { ORG_A } from "../../corrections/fixture.ts";
import { kitchen } from "../fixture.ts";

/** `POST /resolver` completa, con la sesión, la base y el proveedor de IA de mentira. */
const fake = vi.hoisted(() => ({
  calls: 0,
  wait: null as Promise<void> | null,
  lessons: [] as string[],
  proposed: [] as object[],
  output: null as object | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../../lib/plans/api", async () => {
  const { jsonError } = await import("../../../lib/http");
  return {
    planIdOrThrow: (id: string) => id,
    withDrawer: async (handler: (context: object) => Promise<Response>) => {
      try {
        return await handler({
          db: {},
          member: { orgId: ORG_A, userId: "44444444-4444-4444-8444-444444444444" },
        });
      } catch {
        return jsonError(500, "UNEXPECTED", "Algo falló.");
      }
    },
  };
});
vi.mock("../../../lib/plans/store", () => ({
  learnedNotes: async () => fake.lessons,
  loadPlan: async () => ({
    current: null,
    pendingId: null,
    doc: kitchen(),
    messages: [],
    proposals: [],
  }),
}));
/** Lo que la ruta manda a proponer. Guardarlo de verdad se prueba en plan-commands.test.ts. */
vi.mock("../../../lib/plans/commands", () => ({
  proposeCommand: async (_db: unknown, _member: unknown, id: string, order: object) => {
    fake.proposed.push({ id, ...order });
    return { kind: "proposed", seen: "rev|prop" };
  },
}));
vi.mock("@arquiagent/ai-adapter", async (original) => {
  const real = await original<typeof Adapter>();
  return {
    ...real,
    selectAiProvider: () => ({
      primary: {
        name: "real",
        async generateObject() {
          fake.calls += 1;
          await fake.wait;
          return {
            output: fake.output,
            usage: { inputTokens: 1000, outputTokens: 100 },
            model: "claude-haiku-5-5",
            stopReason: null,
          };
        },
      },
      fallback: null,
    }),
  };
});

const { POST } = await import("../../../app/api/planos/[id]/resolver/route.ts");

const PLAN = "33333333-3333-4333-8333-333333333333";
const order = async (said: string, more: object = {}, id = PLAN) => {
  const response = await POST(
    new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({
        said,
        selected: ["e2"],
        view: { kind: "plan", rotation_deg: 0 },
        mode: "maqueta",
        space: "r1",
        seen: viewOf(null, null),
        ...more,
      }),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const SHARED = ["arquiagent.costs", "arquiagent.corrections", "arquiagent.orders"];
beforeEach(() => {
  for (const key of SHARED) delete (globalThis as Record<symbol, unknown>)[Symbol.for(key)];
  Object.assign(fake, { calls: 0, wait: null, lessons: [], proposed: [], output: null });
  vi.stubEnv("ARQUIAGENT_DATA_DIR", "");
  vi.stubEnv("ARQUIAGENT_DEMO_AI", "");
  vi.stubEnv("AI_DAILY_LIMIT_USD", "");
});
afterEach(() => vi.unstubAllEnvs());

const floor = { kind: "finish", target: "r1:floor", material: "porcelanato_gris_60x60" };
const move = { kind: "plan", command: { verb: "move_by", id: "e2", direction: "right", mm: 200 } };
const solution = (over: object) => ({
  steps: [],
  question: null,
  differs: null,
  confidence: 0.95,
  ...over,
});

describe("POST /api/planos/[id]/resolver", () => {
  it("lo del plano queda propuesto y la terminación vuelve a la pantalla", async () => {
    fake.output = solution({ steps: [move, floor] });
    const { status, body } = await order("córrelo 20 a la derecha y piso de porcelanato gris");
    expect(status).toBe(200);
    expect(body).toMatchObject({ kind: "done", proposed: true, differs: null });
    expect(body.ops).toHaveLength(1);
    expect(fake.proposed).toEqual([
      expect.objectContaining({ id: PLAN, source: "phrase", commands: [move.command] }),
    ]);
  });

  it("una pregunta no propone nada en el plano", async () => {
    fake.output = solution({ question: { text: "¿Cuál?", options: [floor, move] } });
    const { body } = await order("cámbialo");
    expect(body).toMatchObject({ kind: "ask", text: "¿Cuál?" });
    expect(body.options).toHaveLength(2);
    expect(fake.proposed).toEqual([]);
  });

  it("con el tope del día en cero no llama a la IA, lo dice y ofrece opciones", async () => {
    vi.stubEnv("AI_DAILY_LIMIT_USD", "0");
    const { status, body } = await order("otra onda", { selected: [] });
    expect(status).toBe(200);
    expect(fake.calls).toBe(0);
    expect(body).toMatchObject({ kind: "ask", limited: true });
    expect(body.text).toContain("tope de gasto");
    expect((body.options as unknown[]).length).toBeGreaterThan(1);
  });

  it("en la demostración no gasta: contestan las reglas", async () => {
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
    const { body } = await order("que se vea más acogedor");
    expect(fake.calls).toBe(0);
    expect(body).toMatchObject({ kind: "ask", limited: false });
  });

  it("dos frases a la vez sobre el mismo plano: la segunda espera", async () => {
    fake.output = solution({ question: { text: "¿Cuál?", options: [floor] } });
    let go = (): void => undefined;
    fake.wait = new Promise((resolve) => (go = resolve));
    const first = order("cámbialo");
    await vi.waitFor(() => expect(fake.calls).toBe(1));
    expect((await order("cámbialo")).status).toBe(409);
    go();
    expect((await first).status).toBe(200);
  });

  it("si el plano cambió, o el pedido viene mal, no hace nada", async () => {
    expect((await order("x", { seen: "otra|" })).body).toMatchObject({ error: { code: "STALE" } });
    expect((await order("x", { mode: "otro" })).status).toBe(400);
    expect((await order("x", { finishes: { "r1:floor": { material: 3 } } })).status).toBe(400);
    expect(fake.calls).toBe(0);
  });
});
