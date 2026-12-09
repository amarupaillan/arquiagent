import { describe, expect, it } from "vitest";

import { AiError } from "@arquiagent/ai-adapter";

import { interpretIntent, type InterpretInput } from "../../lib/interpret/pipeline";
import { harness, META, sampleDoc, sampleStroke, scenario } from "./helpers";

const baseInput = (overrides: Partial<InterpretInput> = {}): InterpretInput => ({
  doc: sampleDoc(),
  strokes: [sampleStroke()],
  recentIntents: [],
  catalogNames: [],
  ...overrides,
});

describe("interpretIntent: propuesta feliz", () => {
  it("ancla el muro al trazo, redondea a 10 mm y no toca el plano", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const doc = sampleDoc();
    const result = await interpretIntent(baseInput({ doc }), h.deps, META);
    expect(result.status).toBe("proposal");
    expect(result.model.attempts).toBe(1);
    // Extremos del trazo (100,300)-(2900,300), redondeados a 10 mm.
    expect(result.ops[0]).toMatchObject({
      op: "wall.add",
      a: { x: 100, y: 300 },
      b: { x: 2900, y: 300 },
      thickness: 150,
    });
    expect(doc.walls.w1).toBeDefined();
    expect(Object.keys(doc.walls)).toEqual(["w1"]);
    expect(h.fake.calls[0]!.model).toBe("claude-haiku-5-5");
    expect(h.fake.calls[0]!.toolName).toBe("propose_interpretation");
  });

  it("guarda intención y propuesta con modelo, latencia, costo y tokens", async () => {
    const h = harness([scenario("wall_add_ok")]);
    await interpretIntent(baseInput(), h.deps, META);
    expect(h.store.intents).toHaveLength(1);
    expect(h.store.proposals[0]).toMatchObject({
      status: "proposal",
      model: "claude-haiku-5-5",
      attempts: 1,
      inputTokens: 1200,
      outputTokens: 180,
    });
    expect(h.store.proposals[0]!.costUsd).toBeCloseTo((1200 * 0.1 + 180 * 0.5) / 1e6, 6);
  });

  it("registra una fila de costo por llamada al modelo", async () => {
    const h = harness([scenario("wall_add_ok")]);
    await interpretIntent(baseInput(), h.deps, META);
    expect(h.ledger.rows).toHaveLength(1);
    expect(h.ledger.rows[0]).toMatchObject({
      org_id: "org-1",
      project_id: "00000000-0000-4000-8000-000000000001",
      source: "llm",
      provider: "fake",
    });
  });
});

describe("reglas de validación (un test por regla)", () => {
  it("regla: un vano fuera de su muro se rechaza y el reintento con la pista lo corrige", async () => {
    const h = harness([scenario("opening_out_of_wall"), scenario("opening_in_wall")]);
    const result = await interpretIntent(baseInput({ strokes: [] }), h.deps, META);
    expect(result.status).toBe("proposal");
    expect(result.model.attempts).toBe(2);
    expect(result.model.name).toBe("claude-sonnet-5-5");
    expect(h.fake.calls[1]!.prompt).toContain("OPENING_OUT_OF_WALL");
  });

  it("regla: un id que no existe se rechaza; tras dos intentos se pregunta", async () => {
    const h = harness([scenario("unknown_id"), scenario("unknown_id")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(result.status).toBe("question");
    expect(h.fake.calls[1]!.prompt).toContain("NOT_FOUND");
    expect(result.question?.options.map((o) => o.label)).toEqual(["Dejar como nota", "Descartar"]);
  });

  it("regla: una cota degenerada (mismo punto) se rechaza", async () => {
    const h = harness([scenario("degenerate_dim"), scenario("degenerate_dim")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(h.fake.calls[1]!.prompt).toContain("DIM_DEGENERATE");
    expect(result.status).toBe("question");
  });

  it("regla: la salida debe respetar el esquema de ops-schema (claves extra se rechazan)", async () => {
    const h = harness([scenario("bad_schema"), scenario("wall_add_ok")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(h.fake.calls[1]!.prompt).toContain("no respeta el esquema");
    expect(result.status).toBe("proposal");
  });

  it("regla: confidence menor que 0,6 pregunta con opciones y nunca aplica sin confirmar", async () => {
    const h = harness([scenario("low_confidence")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(result.status).toBe("question");
    expect(result.question?.options.map((o) => o.label)).toEqual([
      "Aplicar la propuesta",
      "Dejar como nota",
    ]);
    expect(result.model.attempts).toBe(1);
  });

  it("regla: dos lecturas posibles se devuelven como pregunta con opciones tocables", async () => {
    const h = harness([scenario("two_readings")]);
    const result = await interpretIntent(baseInput({ doc: sampleDoc() }), h.deps, META);
    expect(result.status).toBe("question");
    expect(result.question?.options.map((o) => o.label)).toEqual(["Puerta", "Ventana"]);
  });

  it("regla: una opción inválida de la pregunta se descarta", async () => {
    const h = harness([scenario("question_one_invalid_option")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    // Queda una sola opción válida: no alcanza para pregunta, y la confianza 0,9 deja proponer.
    expect(result.status).toBe("proposal");
    expect(result.ops[0]).toMatchObject({ op: "wall.add" });
  });

  it("regla: lo no entendido se convierte en note.add con la tinta, nunca en geometría", async () => {
    const h = harness([scenario("no_ops")]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(result.status).toBe("note");
    expect(result.ops).toHaveLength(1);
    expect(result.ops[0]).toMatchObject({ op: "note.add", stroke_ids: ["s1"] });
  });
});

describe("fallos del proveedor", () => {
  it("un error de clave o red se propaga sin reintentar", async () => {
    const h = harness([{ error: new AiError("UPSTREAM", "caída") }]);
    await expect(interpretIntent(baseInput(), h.deps, META)).rejects.toMatchObject({
      code: "UPSTREAM",
    });
    expect(h.fake.calls).toHaveLength(1);
    expect(h.store.intents).toHaveLength(0);
  });
});

describe("precios y costo de intentos fallidos", () => {
  it("regla: un modelo sin precio falla cerrado y no se llama al proveedor", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const { prices: _ignored, ...rest } = h.deps;
    void _ignored;
    const deps = { ...rest, prices: {} };
    await expect(interpretIntent(baseInput(), deps, META)).rejects.toMatchObject({
      code: "PRICE_UNKNOWN",
    });
    expect(h.fake.calls).toHaveLength(0);
  });

  it("regla: una salida sin herramienta (BAD_OUTPUT) suma sus tokens reales al costo de la propuesta", async () => {
    const h = harness([
      {
        error: new AiError("BAD_OUTPUT", "sin herramienta", {
          inputTokens: 1000,
          outputTokens: 200,
        }),
      },
      scenario("wall_add_ok"),
    ]);
    const result = await interpretIntent(baseInput(), h.deps, META);
    expect(result.status).toBe("proposal");
    // 1.000 + 1.200 entrada y 200 + 180 salida, con precios de Haiku para el primer intento y Sonnet para el reintento.
    const expected = (1000 * 0.1 + 200 * 0.5) / 1e6 + (1200 * 2 + 180 * 10) / 1e6;
    expect(result.model.costUsd).toBeCloseTo(expected, 6);
    expect(result.model.inputTokens).toBe(2200);
  });
});
