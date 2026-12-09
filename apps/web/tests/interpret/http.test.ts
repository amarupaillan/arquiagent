import { describe, expect, it } from "vitest";

import { handleInterpret } from "../../lib/interpret/http";
import { harness, sampleDoc, sampleStroke, scenario } from "./helpers";

const body = (overrides: Record<string, unknown> = {}) =>
  new Request("http://localhost/api/interpret", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      org_id: "org-1",
      project_id: "proj-1",
      doc: sampleDoc(),
      strokes: [{ id: "s1", points: sampleStroke().points }],
      ...overrides,
    }),
  });

describe("POST /api/interpret (handler)", () => {
  it("sin proveedor configurado responde 503 controlado", async () => {
    const response = await handleInterpret(body(), null);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "NOT_CONFIGURED" } });
  });

  it("un cuerpo que no es JSON responde 400", async () => {
    const response = await handleInterpret(
      new Request("http://x", { method: "POST", body: "{no json" }),
      harness([]).deps,
    );
    expect(response.status).toBe(400);
  });

  it("una intención sin trazos responde 400", async () => {
    const h = harness([]);
    const response = await handleInterpret(body({ strokes: [] }), h.deps);
    expect(response.status).toBe(400);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("devuelve la propuesta en snake_case", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps);
    expect(response.status).toBe(200);
    const json = (await response.json()) as Record<string, unknown>;
    expect(json).toMatchObject({ status: "proposal", confidence: 0.92 });
    expect(json).toHaveProperty("intent_id");
    expect(json).toHaveProperty("model.latency_ms");
    expect(json).toHaveProperty("model.cost_usd");
  });
});
