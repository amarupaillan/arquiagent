import type * as Adapter from "@arquiagent/ai-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { viewOf } from "../../lib/plans/state.ts";
import { ORG_A } from "../corrections/fixture.ts";
import { kitchen, SCENE_VIEW } from "../understand/fixture.ts";

const fake = vi.hoisted(() => ({ requests: [] as Array<{ model: string; prompt: string }> }));
vi.mock("server-only", () => ({}));
vi.mock("../../lib/plans/api", () => ({
  planIdOrThrow: (id: string) => id,
  withDrawer: (handler: (context: object) => Promise<Response>) =>
    handler({ db: {}, member: { orgId: ORG_A, userId: "44444444-4444-4444-8444-444444444444" } }),
}));
vi.mock("../../lib/plans/store", () => ({
  loadPlan: async () => ({
    current: null,
    pendingId: null,
    doc: kitchen(),
    messages: [],
    proposals: [],
  }),
}));
vi.mock("@arquiagent/ai-adapter", async (original) => ({
  ...(await original<typeof Adapter>()),
  selectAiProvider: () => ({
    primary: {
      name: "real",
      async generateObject(request: { model: string; prompt: string }) {
        fake.requests.push(request);
        return {
          output: {
            about: "finish",
            changes: [{ target: "*:floor", material: "porcelanato", tile_mm: { w: 200, h: 200 } }],
            question: null,
            not_done: [],
          },
          usage: { inputTokens: 1000, outputTokens: 100 },
          model: "claude-haiku-5-5",
          stopReason: null,
        };
      },
    },
    fallback: null,
  }),
}));

const { POST } = await import("../../app/api/planos/[id]/terminacion/route.ts");
const ask = async (more: object = {}) => {
  const response = await POST(
    new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({
        said: "no, que sea 20x20",
        seen: viewOf(null, null),
        view: SCENE_VIEW,
        turns: [{ said: "piso gris", answer: "¿Cuál de estas?", options: ["Porcelanato gris"] }],
        ...more,
      }),
    }),
    { params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("arquiagent.costs")];
  fake.requests = [];
  vi.stubEnv("ARQUIAGENT_DATA_DIR", "");
  vi.stubEnv("ARQUIAGENT_DEMO_AI", "");
  vi.stubEnv("AI_DAILY_LIMIT_USD", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/planos/[id]/terminacion", () => {
  it("lee con el modelo chico, con la conversación, y devuelve cambios sin guardar nada", async () => {
    const { status, body } = await ask();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      kind: "ops",
      ops: [{ target: "*:floor", finish: { tile: { w: 200, h: 200 } } }],
    });
    expect(fake.requests[0]?.model).toBe("claude-haiku-5-5");
    expect(fake.requests[0]?.prompt).toContain("Opciones: «Porcelanato gris»");
  });

  it("en la demostración no gasta: lo contestan las reglas", async () => {
    vi.stubEnv("ARQUIAGENT_DEMO", "1");
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "");
    const { body } = await ask();
    expect(body).toEqual({ kind: "unavailable" });
    expect(fake.requests).toEqual([]);
  });

  it("un pedido con otra forma o de una versión vieja no llega a la IA", async () => {
    expect((await ask({ turns: "x" })).status).toBe(400);
    expect((await ask({ seen: "otra|" })).status).toBe(409);
    expect(fake.requests).toEqual([]);
  });
});
