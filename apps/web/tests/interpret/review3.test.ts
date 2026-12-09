import { describe, expect, it } from "vitest";

import {
  createFakeAiProvider,
  createMeteredAi,
  AiError,
  ANTHROPIC_PRICES,
} from "@arquiagent/ai-adapter";

import { createMemoryLedger } from "../../lib/costs/ledger";
import { handleInterpret, MAX_BODY_BYTES } from "../../lib/interpret/http";
import { interpretIntent, type InterpretInput } from "../../lib/interpret/pipeline";
import { handleTranscribe } from "../../lib/transcribe";
import { allowAuth, harness, META, sampleDoc, sampleStroke, scenario, UUID } from "./helpers";

const body = () =>
  JSON.stringify({ doc: sampleDoc(), strokes: [{ id: "s1", points: sampleStroke().points }] });

const interpretUrl = (query: string) =>
  new Request(`http://localhost/api/interpret${query}`, {
    method: "POST",
    body: body(),
    headers: { "content-type": "application/json" },
  });

describe("project_id estricto (antes del gate)", () => {
  const cases: Array<[string, string]> = [
    ["vacío", "?project_id="],
    ["UUID malformado", "?project_id=1234-no-es-uuid"],
    ["1 MB de texto", `?project_id=${"a".repeat(1024 * 1024)}`],
  ];
  for (const [label, query] of cases) {
    it(`interpret: ${label} → 400 y el proveedor no se llama`, async () => {
      const h = harness([scenario("wall_add_ok")]);
      const response = await handleInterpret(interpretUrl(query), h.deps, allowAuth());
      expect(response.status).toBe(400);
      expect(h.fake.calls).toHaveLength(0);
    });
    it(`transcribe: ${label} → 400 sin llamar a la voz`, async () => {
      let calls = 0;
      const response = await handleTranscribe(
        new Request(`http://localhost/api/transcribe${query}`, {
          method: "POST",
          headers: { "content-type": "audio/webm" },
          body: new Uint8Array([1]),
        }),
        {
          auth: allowAuth(),
          voice: {
            name: "v",
            transcribe: async () => {
              calls += 1;
              return { text: "x", durationSeconds: 1, model: "m" };
            },
          },
          ledger: createMemoryLedger(),
          usdPerMinute: 0.01,
        },
      );
      expect(response.status).toBe(400);
      expect(calls).toBe(0);
    });
  }
  it("un UUID válido sigue pasando", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const response = await handleInterpret(
      interpretUrl(`?project_id=${UUID}`),
      h.deps,
      allowAuth(),
    );
    expect(response.status).toBe(200);
  });
});

describe("tope de 4 MB con sesión válida", () => {
  it("cuerpo mayor que el tope → 413 y 0 llamadas al proveedor", async () => {
    const h = harness([scenario("wall_add_ok")]);
    const big = new Request(`http://localhost/api/interpret?project_id=${UUID}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "x".repeat(MAX_BODY_BYTES + 1),
    });
    const response = await handleInterpret(big, h.deps, allowAuth());
    expect(response.status).toBe(413);
    expect(h.fake.calls).toHaveLength(0);
  });
});

describe("ajuste: rejilla y sin fallback silencioso", () => {
  it("ancla fuera de rejilla → la propuesta es nota con ADJUST_OFF_GRID (no emite el muro)", async () => {
    const doc = {
      ...sampleDoc(),
      walls: {
        w1: {
          id: "w1",
          a: { x: 1003, y: 0 },
          b: { x: 3000, y: 0 },
          thickness: 150,
          kind: "existing" as const,
        },
      },
    };
    const h = harness([
      {
        output: {
          ops: [{ op: "wall.add", a: { x: 1003, y: 0 }, b: { x: 2000, y: 0 }, thickness: 150 }],
          confidence: 0.95,
        },
      },
    ]);
    const input: InterpretInput = {
      doc,
      strokes: [
        {
          id: "s9",
          points: [
            { x: 100, y: 5000 },
            { x: 2900, y: 5000 },
          ],
        },
      ],
      recentIntents: [],
      catalogNames: [],
    };
    const result = await interpretIntent(input, h.deps, META);
    expect(result.status).toBe("note");
    expect(result.adjustError?.code).toBe("ADJUST_OFF_GRID");
    expect(result.ops.some((op) => op.op === "wall.add")).toBe(false);
  });

  it("ajuste que no valida (abertura que sale del muro al redondear) → ADJUST_FAILED, sin ops crudas", async () => {
    const doc = {
      ...sampleDoc(),
      walls: {
        w1: {
          id: "w1",
          a: { x: 0, y: 0 },
          b: { x: 1000, y: 0 },
          thickness: 150,
          kind: "existing" as const,
        },
      },
    };
    const h = harness([
      {
        output: {
          ops: [{ op: "opening.add", wall_id: "w1", offset: 645, width: 355, type: "door" }],
          confidence: 0.95,
        },
      },
    ]);
    const result = await interpretIntent(
      { doc, strokes: [sampleStroke()], recentIntents: [], catalogNames: [] },
      h.deps,
      META,
    );
    expect(result.status).toBe("note");
    expect(result.adjustError?.code).toBe("ADJUST_FAILED");
    expect(result.ops.every((op) => op.op === "note.add")).toBe(true);
  });
});

describe("libro: idempotencia y diagnóstico", () => {
  it("insertar dos veces la misma clave deja una sola fila", async () => {
    const ledger = createMemoryLedger();
    const row = {
      request_id: "r-1",
      org_id: "o",
      project_id: null,
      source: "llm" as const,
      provider: "fake",
      ref: "{}",
      usd: 0.1,
      at: "t",
    };
    await ledger.insert(row);
    await ledger.insert(row);
    expect(ledger.rows).toHaveLength(1);
  });

  it("costo perdido en /api/interpret: 500 con COST_LEDGER_FAILED y original_code del proveedor", async () => {
    const h = harness([]);
    const ai = createMeteredAi({
      provider: createFakeAiProvider({ replies: [{ error: new AiError("UPSTREAM", "caída") }] }),
      prices: ANTHROPIC_PRICES,
      sink: { record: () => Promise.reject(new Error("base caída")) },
      logger: () => {},
    });
    const response = await handleInterpret(
      interpretUrl(`?project_id=${UUID}`),
      { ...h.deps, ai },
      allowAuth(),
    );
    expect(response.status).toBe(500);
    const json = (await response.json()) as {
      error: { code: string; original_code: string | null };
    };
    expect(json.error.code).toBe("COST_LEDGER_FAILED");
    expect(json.error.original_code).toBe("UPSTREAM");
  });
});
