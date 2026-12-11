import { describe, expect, it } from "vitest";

import {
  ANTHROPIC_PRICES,
  createFakeAiProvider,
  createMeteredAi,
  estimateUsd,
  type CallRecord,
} from "../src/index.ts";
import { AiError, type ObjectRequest } from "../src/types.ts";
import { CostLedgerError } from "../src/metering.ts";
import { createAnthropicProvider } from "../src/providers/anthropic.ts";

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
        requestId: expect.any(String),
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
        fallbackFrom: null,
        billing: "metered",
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

  it("si el libro de costos falla tras una llamada exitosa, lanza COST_LEDGER_FAILED con el costo real y sin fila falsa de costo cero", async () => {
    const attempts: CallRecord[] = [];
    const provider = createFakeAiProvider({
      replies: [{ output: { ok: true }, usage: { inputTokens: 1000, outputTokens: 200 } }],
    });
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: {
        record: (row) => {
          attempts.push(row);
          throw new Error("base caída");
        },
      },
    });
    const error = await metered
      .generateObject(request, { orgId: "o", purpose: "interpret" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CostLedgerError);
    expect((error as CostLedgerError).code).toBe("COST_LEDGER_FAILED");
    expect((error as CostLedgerError).usd).toBe(0.0002);
    expect((error as CostLedgerError).response?.output).toEqual({ ok: true });
    // Solo filas de costo real (ok: true), nunca una de usd 0 tras la falla.
    expect(attempts.every((row) => row.ok && row.usd === 0.0002)).toBe(true);
    expect(provider.calls).toHaveLength(1);
  });

  it("un fallo transitorio del libro de costos se reintenta y no se pierde el costo", async () => {
    const rows: CallRecord[] = [];
    let failures = 1;
    const metered = createMeteredAi({
      provider: createFakeAiProvider({
        replies: [{ output: 1, usage: { inputTokens: 10, outputTokens: 0 } }],
      }),
      prices: ANTHROPIC_PRICES,
      sink: {
        record: (row) => {
          if (failures-- > 0) throw new Error("transitorio");
          rows.push(row);
        },
      },
    });
    await metered.generateObject(request, { orgId: "o", purpose: "interpret" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ok: true, usd: 0.000001 });
  });

  it("una llamada fallida con BAD_OUTPUT registra los tokens reales y su costo", async () => {
    const rows: CallRecord[] = [];
    const provider = createFakeAiProvider({
      replies: [
        {
          error: new AiError("BAD_OUTPUT", "sin herramienta", {
            inputTokens: 1000,
            outputTokens: 200,
          }),
        },
      ],
    });
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
    });
    await expect(
      metered.generateObject(request, { orgId: "o", purpose: "interpret" }),
    ).rejects.toMatchObject({ code: "BAD_OUTPUT" });
    expect(rows[0]).toMatchObject({
      ok: false,
      errorCode: "BAD_OUTPUT",
      inputTokens: 1000,
      outputTokens: 200,
      usd: 0.0002,
    });
  });

  it("BAD_OUTPUT con libro que falla dos veces lanza COST_LEDGER_FAILED con el costo real y sin fila de costo cero", async () => {
    const stored: CallRecord[] = [];
    let writes = 0;
    const metered = createMeteredAi({
      provider: createFakeAiProvider({
        replies: [
          {
            error: new AiError("BAD_OUTPUT", "sin herramienta", {
              inputTokens: 1000,
              outputTokens: 200,
            }),
          },
        ],
      }),
      prices: ANTHROPIC_PRICES,
      sink: {
        record: (row) => {
          writes += 1;
          if (row.ok) stored.push(row);
          throw new Error("base caída");
        },
      },
    });
    const error = await metered
      .generateObject(request, { orgId: "o", purpose: "interpret" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CostLedgerError);
    expect((error as CostLedgerError).code).toBe("COST_LEDGER_FAILED");
    expect((error as CostLedgerError).usd).toBe(0.0002);
    expect((error as CostLedgerError).originalCode).toBe("BAD_OUTPUT");
    expect(writes).toBe(2);
    expect(stored).toHaveLength(0);
  });

  it("idempotencia: insert confirmado + timeout deja 1 fila, y el reintento usa la misma clave", async () => {
    const store = new Map<string, CallRecord>();
    const keys: string[] = [];
    let timeoutOnce = true;
    const metered = createMeteredAi({
      provider: createFakeAiProvider({
        replies: [{ output: 1, usage: { inputTokens: 1000, outputTokens: 200 } }],
      }),
      prices: ANTHROPIC_PRICES,
      sink: {
        record: (row) => {
          keys.push(row.requestId);
          // Upsert por clave: el reintento no duplica.
          store.set(row.requestId, row);
          if (timeoutOnce) {
            timeoutOnce = false;
            throw new Error("timeout tras confirmar");
          }
        },
      },
    });
    await metered.generateObject(request, { orgId: "o", purpose: "interpret" });
    expect(store.size).toBe(1);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it("costo perdido: emite log estructurado con modelo, tokens y usd, sin el prompt", async () => {
    const events: Array<Record<string, unknown>> = [];
    const metered = createMeteredAi({
      provider: createFakeAiProvider({
        replies: [
          {
            output: { secreto: "prompt-privado" },
            usage: { inputTokens: 1000, outputTokens: 200 },
          },
        ],
      }),
      prices: ANTHROPIC_PRICES,
      sink: { record: () => Promise.reject(new Error("base caída")) },
      logger: (event) => void events.push({ ...event }),
    });
    await expect(
      metered.generateObject(request, { orgId: "o", purpose: "interpret" }),
    ).rejects.toMatchObject({ code: "COST_LEDGER_FAILED" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "cost_ledger_failed",
      model: "claude-haiku-5-5",
      input_tokens: 1000,
      output_tokens: 200,
      usd: 0.0002,
    });
    expect(JSON.stringify(events[0])).not.toContain("prompt-privado");
    expect(JSON.stringify(events[0])).not.toContain("hola");
  });

  it("el error de libro conserva el código original del proveedor", async () => {
    const metered = createMeteredAi({
      provider: createFakeAiProvider({
        replies: [{ error: new AiError("UPSTREAM", "caída", { inputTokens: 5, outputTokens: 0 }) }],
      }),
      prices: ANTHROPIC_PRICES,
      sink: { record: () => Promise.reject(new Error("x")) },
      logger: () => {},
    });
    const error = await metered
      .generateObject(request, { orgId: "o", purpose: "interpret" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CostLedgerError);
    expect((error as CostLedgerError).originalCode).toBe("UPSTREAM");
  });
});

describe("llamada que nunca salió (sin clave)", () => {
  it("NOT_CONFIGURED no genera fila de costo", async () => {
    const rows: CallRecord[] = [];
    const metered = createMeteredAi({
      provider: createAnthropicProvider({}),
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
    });
    await expect(
      metered.generateObject(request, { orgId: "o", purpose: "interpret" }),
    ).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    expect(rows).toHaveLength(0);
  });
});
