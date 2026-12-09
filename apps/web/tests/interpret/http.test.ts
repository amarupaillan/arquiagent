import { describe, expect, it } from "vitest";

import { handleInterpret } from "../../lib/interpret/http";
import { allowAuth, harness, sampleDoc, sampleStroke, scenario } from "./helpers";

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
    const response = await handleInterpret(body(), null, allowAuth());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "NOT_CONFIGURED" } });
  });

  it("un cuerpo que no es JSON responde 400", async () => {
    const response = await handleInterpret(
      new Request("http://x", { method: "POST", body: "{no json" }),
      harness([]).deps,
      allowAuth(),
    );
    expect(response.status).toBe(400);
  });

  it("una intención sin trazos responde 400", async () => {
    const h = harness([]);
    const response = await handleInterpret(body({ strokes: [] }), h.deps, allowAuth());
    expect(response.status).toBe(400);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("sin control de acceso responde 503 y no llama al modelo", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps, null);
    expect(response.status).toBe(503);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("sin sesión responde 401", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps, {
      authorize: async () => ({ ok: false, reason: "unauthenticated" }),
    });
    expect(response.status).toBe(401);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("el org_id del cuerpo se ignora: la organización es la de la sesión", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(
      body({ org_id: "org-ajena" }),
      h.deps,
      allowAuth("org-sesion"),
    );
    expect(response.status).toBe(200);
    expect(h.ledger.rows[0]!.org_id).toBe("org-sesion");
    expect(h.store.intents[0]!.orgId).toBe("org-sesion");
  });

  it("devuelve la propuesta en snake_case", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps, allowAuth());
    expect(response.status).toBe(200);
    const json = (await response.json()) as Record<string, unknown>;
    expect(json).toMatchObject({ status: "proposal", confidence: 0.92 });
    expect(json).toHaveProperty("intent_id");
    expect(json).toHaveProperty("model.latency_ms");
    expect(json).toHaveProperty("model.cost_usd");
  });
});
