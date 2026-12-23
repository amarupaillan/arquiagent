import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  AiError,
  type AiProvider,
  ANTHROPIC_PRICES,
  createFakeAiProvider,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";
import { emptyDoc } from "@arquiagent/plan-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSharedCosts,
  DailyLimitError,
  dailyLimitUsd,
  DEFAULT_DAILY_LIMIT_USD,
  limitedAi,
} from "../lib/costs/shared.ts";
import { readSketch } from "../lib/sketch/read.ts";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";
const NOON = new Date("2026-12-22T15:00:00Z");
const request: ObjectRequest = {
  model: "claude-opus-5-5",
  system: "s",
  prompt: "p".repeat(3000),
  schema: {},
  toolName: "t",
  maxTokens: 10_000,
};
/** 100.000 de entrada y 5.000 de salida: USD 0,50 a precio de API. */
const reply = { output: {}, usage: { inputTokens: 100_000, outputTokens: 5000 } };

let dir: string;
beforeEach(() => {
  // Quien mide anota la hora de verdad: con otra fecha en el registro, desde el día siguiente no calzan.
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  dir = mkdtempSync(join(tmpdir(), "arquiagent-costs-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(limitUsd: number, more: { dir?: string; now?: () => Date; count?: number } = {}) {
  const now = more.now ?? (() => NOON);
  const costs = createSharedCosts({ dir: more.dir, now });
  const fake = createFakeAiProvider({
    replies: Array.from({ length: more.count ?? 20 }, () => reply),
  });
  const ai = (orgId: string, provider: AiProvider = fake) =>
    limitedAi({
      provider,
      prices: ANTHROPIC_PRICES,
      costs,
      limitUsd,
      meta: { orgId, projectId: null, purpose: "command" },
    });
  return { costs, ai, calls: fake.calls };
}

describe("tope diario", () => {
  it("se revisa antes de llamar, y cada organización tiene el suyo", async () => {
    const { ai, calls, costs } = setup(1.2);
    await ai(ORG_A).generateObject(request);
    await ai(ORG_A).generateObject(request);
    expect(await costs.spentToday(ORG_A)).toBeCloseTo(1, 5);
    await expect(ai(ORG_A).generateObject(request)).rejects.toBeInstanceOf(DailyLimitError);
    expect(calls).toHaveLength(2);
    await ai(ORG_B).generateObject(request);
    expect(calls).toHaveLength(3);
  });

  it("300 llamadas a la vez no lo pasan: cada una aparta su costo antes de salir", async () => {
    const { ai, calls, costs } = setup(1, { count: 300 });
    const all = await Promise.allSettled(
      Array.from({ length: 300 }, () => ai(ORG_A).generateObject(request)),
    );
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThanOrEqual(4);
    expect(all.filter((one) => one.status === "rejected").length).toBe(300 - calls.length);
    expect(costs.reserved(ORG_A)).toBe(0);
  });

  it("la suscripción también cuenta, a lo que costaría por API", async () => {
    const { ai, costs } = setup(10);
    const fake = createFakeAiProvider({ replies: [reply] });
    await ai(ORG_A, { ...fake, billing: "subscription" }).generateObject(request);
    expect(await costs.spentToday(ORG_A)).toBeCloseTo(0.5, 5);
  });

  it("una llamada que no alcanzó a salir suelta lo apartado", async () => {
    const { ai, costs } = setup(10);
    const full: AiProvider = {
      ...createFakeAiProvider({ replies: [] }),
      generateObject: () => Promise.reject(new AiError("USAGE_LIMIT", "Llegó a su tope.")),
    };
    await expect(ai(ORG_A, full).generateObject(request)).rejects.toThrow();
    expect(costs.reserved(ORG_A)).toBe(0);
  });

  it("una que se corta sin decir cuánto gastó queda contada: no se puede fallar gratis", async () => {
    const { ai, costs } = setup(1);
    const cut = (code: "UPSTREAM" | "NOT_CONFIGURED") =>
      ai(ORG_A, {
        ...createFakeAiProvider({ replies: [] }),
        generateObject: () => Promise.reject(new AiError(code, "Se cortó.")),
      }).generateObject(request);
    await expect(cut("NOT_CONFIGURED")).rejects.toThrow();
    expect(costs.reserved(ORG_A)).toBe(0);
    await expect(cut("UPSTREAM")).rejects.toThrow();
    expect(costs.reserved(ORG_A)).toBeGreaterThan(0);
    let tries = 0;
    for (; tries < 500; tries += 1) {
      const error = await cut("UPSTREAM").catch((reason: unknown) => reason);
      if (error instanceof DailyLimitError) break;
    }
    expect(tries).toBeLessThan(500);
    expect(await costs.spentToday(ORG_B)).toBe(0);
  });

  it("el día es el de Chile", async () => {
    let now = new Date("2026-12-23T02:00:00Z"); // 23:00 del 22 en Santiago
    const { ai, costs } = setup(10, { now: () => now });
    await ai(ORG_A).generateObject(request);
    expect(await costs.spentToday(ORG_A)).toBeGreaterThan(0);
    now = new Date("2026-12-23T04:00:00Z");
    expect(await costs.spentToday(ORG_A)).toBe(0);
  });

  it("el mensaje lo entiende cualquiera, también al leer un croquis", async () => {
    const generateObject = () => Promise.reject(new DailyLimitError());
    const read = readSketch(
      { doc: emptyDoc(), said: "x", lessons: [], history: [] },
      { ai: { generateObject }, model: "m", effort: "low" },
    );
    await expect(read).rejects.toThrow(/hoy.*mañana/i);
  });
});

describe("registro en disco", () => {
  it("sigue ahí al reiniciar, y no guarda lo que se dijo", async () => {
    await setup(10, { dir }).ai(ORG_A).generateObject(request);
    expect(await setup(10, { dir }).costs.spentToday(ORG_A)).toBeCloseTo(0.5, 5);
    const file = join(dir, "costs", `${ORG_A}.jsonl`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).not.toContain("ppp");
  });

  it("una línea a medias no se traga la siguiente", async () => {
    await setup(10, { dir }).ai(ORG_A).generateObject(request);
    appendFileSync(join(dir, "costs", `${ORG_A}.jsonl`), '{"request_id":"a');
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await setup(10, { dir }).ai(ORG_A).generateObject(request);
    expect(await setup(10, { dir }).costs.spentToday(ORG_A)).toBeCloseTo(1, 5);
  });

  it("no sale de su carpeta", async () => {
    await expect(setup(10, { dir }).ai("../x").generateObject(request)).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("si no se puede anotar, la respuesta no se usa", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ai, costs } = setup(10);
    costs.insert = () => Promise.reject(new Error("disco lleno"));
    await expect(ai(ORG_A).generateObject(request)).rejects.toMatchObject({
      code: "COST_LEDGER_FAILED",
    });
  });
});

describe("AI_DAILY_LIMIT_USD", () => {
  it("acepta un número, también 0; si no se entiende, vale el tope por defecto", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(dailyLimitUsd({ AI_DAILY_LIMIT_USD: "2.5" })).toBe(2.5);
    expect(dailyLimitUsd({ AI_DAILY_LIMIT_USD: "0" })).toBe(0);
    for (const bad of [undefined, "", "mucho", "-1", "Infinity"]) {
      expect(dailyLimitUsd({ AI_DAILY_LIMIT_USD: bad })).toBe(DEFAULT_DAILY_LIMIT_USD);
    }
  });
});
