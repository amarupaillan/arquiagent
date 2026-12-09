import { describe, expect, it } from "vitest";

import { handleInterpret, MAX_BODY_BYTES } from "../../lib/interpret/http";
import { allowAuth, harness, sampleDoc, sampleStroke, scenario } from "./helpers";

const payload = (overrides: Record<string, unknown> = {}) => ({
  doc: sampleDoc(),
  strokes: [{ id: "s1", points: sampleStroke().points }],
  ...overrides,
});

const body = (
  overrides: Record<string, unknown> = {},
  query = "?project_id=00000000-0000-4000-8000-000000000001",
) =>
  new Request(`http://localhost/api/interpret${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload(overrides)),
  });

/** Cuerpo en stream que cuenta cuántas veces se le pidieron datos. */
function countedStream(total: number): { request: Request; pulls: () => number } {
  let sent = 0;
  let pulls = 0;
  // highWaterMark 0: no se pide nada hasta que alguien lea (así el contador es fiel).
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls += 1;
        if (sent >= total) {
          controller.close();
          return;
        }
        const size = Math.min(1024 * 1024, total - sent);
        sent += size;
        controller.enqueue(new Uint8Array(size));
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request(
    "http://localhost/api/interpret?project_id=00000000-0000-4000-8000-000000000001",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit,
  );
  return { request, pulls: () => pulls };
}

describe("POST /api/interpret (handler)", () => {
  it("sin control de acceso responde 503 y no llama al modelo", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps, null);
    expect(response.status).toBe(503);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("sin sesión y con cuerpo mayor que el tope responde 401 sin leer el cuerpo", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const stream = countedStream(MAX_BODY_BYTES + 1);
    const response = await handleInterpret(stream.request, h.deps, {
      authorize: async () => ({ ok: false, reason: "unauthenticated" }),
    });
    expect(response.status).toBe(401);
    expect(stream.pulls()).toBe(0);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("sin sesión y con cuerpo mayor que el tope, sin control de acceso, responde 503 sin leer el cuerpo", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const stream = countedStream(MAX_BODY_BYTES + 1);
    const response = await handleInterpret(stream.request, h.deps, null);
    expect(response.status).toBe(503);
    expect(stream.pulls()).toBe(0);
  });

  it("sin sesión y con JSON válido responde 401 y el proveedor no se llama", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(body(), h.deps, {
      authorize: async () => ({ ok: false, reason: "unauthenticated" }),
    });
    expect(response.status).toBe(401);
    expect(h.fake.calls).toHaveLength(0);
  });

  it("un cuerpo que no es JSON responde 400", async () => {
    const response = await handleInterpret(
      new Request(
        "http://localhost/api/interpret?project_id=00000000-0000-4000-8000-000000000001",
        {
          method: "POST",
          body: "{no json",
        },
      ),
      harness([]).deps,
      allowAuth(),
    );
    expect(response.status).toBe(400);
  });

  it("sin project_id responde 400 tras autorizar", async () => {
    const response = await handleInterpret(
      new Request("http://localhost/api/interpret", { method: "POST", body: "{}" }),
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
