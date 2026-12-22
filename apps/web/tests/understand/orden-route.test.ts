import type * as Adapter from "@arquiagent/ai-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { viewOf } from "../../lib/plans/state.ts";
import { ORG_A } from "../corrections/fixture.ts";
import { kitchen } from "./fixture.ts";

/** La ruta completa, con la sesión, la base y el proveedor de IA de mentira. */
const fake = vi.hoisted(() => ({
  calls: 0,
  wait: null as Promise<void> | null,
  lessons: [] as string[],
  proposed: [] as object[],
}));
vi.mock("server-only", () => ({}));
vi.mock("../../lib/plans/api", async () => {
  const { jsonError } = await import("../../lib/http");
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
vi.mock("../../lib/plans/store", () => ({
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
vi.mock("../../lib/plans/commands", () => ({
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
            output: {
              commands: [{ verb: "move_by", id: "e2", direction: "right", mm: 500 }],
              question: null,
              beyond: null,
              confidence: 0.9,
            },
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

const { POST } = await import("../../app/api/planos/[id]/orden/route.ts");

const PLAN = "33333333-3333-4333-8333-333333333333";
const order = async (said: string, id = PLAN) => {
  const response = await POST(
    new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({
        said,
        selected: ["e2"],
        seen: viewOf(null, null),
      }),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const SHARED = ["arquiagent.costs", "arquiagent.corrections", "arquiagent.orders"];
beforeEach(() => {
  for (const key of SHARED) delete (globalThis as Record<symbol, unknown>)[Symbol.for(key)];
  Object.assign(fake, { calls: 0, wait: null, lessons: [], proposed: [] });
  vi.stubEnv("ARQUIAGENT_DATA_DIR", "");
  vi.stubEnv("ARQUIAGENT_DEMO_AI", "");
  vi.stubEnv("AI_DAILY_LIMIT_USD", "");
});
afterEach(() => vi.unstubAllEnvs());

const NEEDS_AI = "córrela 50 pa la derecha no más";

describe("POST /api/planos/[id]/orden", () => {
  it("deja la propuesta hecha y no le manda operaciones a la pantalla", async () => {
    const { status, body } = await order(NEEDS_AI);
    expect(status).toBe(200);
    expect(body).toMatchObject({ kind: "proposed" });
    expect(body).not.toHaveProperty("ops");
    expect(body).not.toHaveProperty("commands");
    expect(fake.proposed).toEqual([
      expect.objectContaining({
        id: PLAN,
        commands: [{ verb: "move_by", id: "e2", direction: "right", mm: 500 }],
        said: NEEDS_AI,
        selected: ["e2"],
        source: "phrase",
        correctionId: body.correction_id,
      }),
    ]);
    expect(fake.calls).toBe(1);
  });

  it("una orden a la vez por plano; en otro plano no espera", async () => {
    let done = (): void => undefined;
    fake.wait = new Promise((resolve) => {
      done = resolve;
    });
    const first = order(NEEDS_AI);
    await vi.waitFor(() => expect(fake.calls).toBe(1));
    const rest = await Promise.all(Array.from({ length: 50 }, () => order(NEEDS_AI)));
    expect(rest.every(({ status, body }) => status === 409 && codeOf(body) === "BUSY")).toBe(true);
    const other = order(NEEDS_AI, "55555555-5555-4555-8555-555555555555");
    await vi.waitFor(() => expect(fake.calls).toBe(2));
    done();
    expect((await first).status).toBe(200);
    expect((await other).status).toBe(200);
    expect((await order(NEEDS_AI)).status).toBe(200);
  });

  it("con el tope del día usado no llama a la IA y lo dice; lo simple sigue andando", async () => {
    vi.stubEnv("AI_DAILY_LIMIT_USD", "0");
    const { status, body } = await order(NEEDS_AI);
    expect(status).toBe(429);
    expect(body).toMatchObject({ error: { code: "AI_DAILY_LIMIT" } });
    expect(JSON.stringify(body)).toContain("tope");
    expect(fake.calls).toBe(0);
    expect((await order("50 a la derecha")).body).toMatchObject({ kind: "proposed" });
  });

  it("en la demostración nunca llega a un proveedor de verdad", async () => {
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
    expect((await order("50 a la derecha")).body).toMatchObject({ kind: "proposed" });
    expect((await order(NEEDS_AI)).body).toMatchObject({ kind: "escalate" });
    expect(fake.calls).toBe(0);
  });
});

const codeOf = (body: Record<string, unknown>): string | undefined =>
  (body.error as { code?: string } | undefined)?.code;
