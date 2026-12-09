import { describe, expect, it } from "vitest";

import {
  ANTHROPIC_PRICES,
  createFakeAiProvider,
  createMeteredAi,
  estimateUsd,
  type CallRecord,
} from "../src/index.ts";
import { AiError, type ObjectRequest } from "../src/types.ts";

const request: ObjectRequest = {
  model: "claude-haiku-5-5",
  system: "sistema",
  prompt: "hola",
  schema: { type: "object" },
  toolName: "t",
  maxTokens: 100,
};

function clockSeq(values: number[]): () => number {
  const copy = [...values];
  return () => copy.shift() ?? 0;
}

describe("estimateUsd", () => {
  it("calcula costo por millón de tokens con el precio de Haiku 5.5", () => {
    // 1.000 entrada a 0,10 + 200 salida a 0,50 por millón = 0,0002 USD
    expect(
      estimateUsd(ANTHROPIC_PRICES["claude-haiku-5-5"]!, { inputTokens: 1000, outputTokens: 200 }),
    ).toBe(0.0002);
  });
});

describe("createMeteredAi", () => {
  it("registra tokens, costo y latencia de una llamada exitosa", async () => {
    const rows: CallRecord[] = [];
    const provider = createFakeAiProvider({
      replies: [{ output: { ok: true }, usage: { inputTokens: 1000, outputTokens: 200 } }],
    });
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
      clock: clockSeq([100, 350]),
      now: () => new Date("2026-12-09T12:00:00.000Z"),
    });
    const result = await metered.generateObject(request, {
      orgId: "org-1",
      projectId: "p-1",
      purpose: "interpret",
    });
    expect(result.output).toEqual({ ok: true });
    expect(rows).toEqual([
      {
        orgId: "org-1",
        projectId: "p-1",
        purpose: "interpret",
        source: "llm",
        provider: "fake",
        model: "claude-haiku-5-5",
        inputTokens: 1000,
        outputTokens: 200,
        latencyMs: 250,
        usd: 0.0002,
        ok: true,
        at: "2026-12-09T12:00:00.000Z",
      },
    ]);
  });

  it("registra la llamada fallida con código y sin tokens", async () => {
    const rows: CallRecord[] = [];
    const provider = createFakeAiProvider({ replies: [{ error: new AiError("BAD_OUTPUT", "x") }] });
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
      clock: clockSeq([0, 40]),
    });
    await expect(
      metered.generateObject(request, { orgId: "o", purpose: "interpret" }),
    ).rejects.toMatchObject({ code: "BAD_OUTPUT" });
    expect(rows[0]).toMatchObject({ ok: false, errorCode: "BAD_OUTPUT", usd: 0, latencyMs: 40 });
  });

  it("falla cerrado si el modelo no tiene precio y no llama al proveedor", async () => {
    const provider = createFakeAiProvider({ replies: [{ output: {} }] });
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: { record: () => {} },
    });
    await expect(
      metered.generateObject(
        { ...request, model: "modelo-sin-precio" },
        { orgId: "o", purpose: "interpret" },
      ),
    ).rejects.toMatchObject({ code: "PRICE_UNKNOWN" });
    expect(provider.calls).toHaveLength(0);
  });
});
