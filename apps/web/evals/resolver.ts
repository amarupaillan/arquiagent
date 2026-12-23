/**
 * Las 30 frases de `resolver.json`, antes y después del paso que busca cómo resolver:
 *
 *   node --conditions=react-server apps/web/evals/resolver.ts [--ia] [--max-calls 40]
 *
 * `dead`: "No le entendí" o "no cabe" sin nada que tocar. `button`: "No le entendí" con el botón
 * "Que lo vea la IA", que cuesta una lectura completa.
 *
 * Sin `--ia` no llama a nadie: mide lo que se resuelve con reglas y calcula cuánto costaría cada
 * frase que llega a la IA, por el largo del pedido (4 letras por token) y la tabla de precios. Con
 * `--ia` pregunta de verdad, con la suscripción de la CLI `claude`, y cuenta los tokens reales.
 */
import { parseArgs } from "node:util";

import {
  AiError,
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";
import { readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };

import type { Rung } from "../lib/understand/solve/solver.ts";
import type { PlanDoc } from "../lib/understand/types.ts";
import { after, before, CASES, judgeCase, type Verdict } from "./resolver-run.ts";

const { values } = parseArgs({
  options: {
    ia: { type: "boolean", default: false },
    small: { type: "string", default: "claude-haiku-5-5" },
    big: { type: "string", default: "claude-opus-5-5" },
    "max-calls": { type: "string", default: "40" },
  },
});

/** La cocina en L, con un mesón: es el plano de las pruebas. */
function plan(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  read.plan.equipment.e2 = {
    id: "e2",
    label: "mesón",
    footprint: { w: 1800, d: 700 },
    position: { x: 1200, y: 350 },
    rotation: 0,
    provisional: true,
  };
  return read.plan;
}

const LETTERS_PER_TOKEN = 4;
/** Una respuesta con una pregunta y cuatro opciones. */
const REPLY_TOKENS = 250;
const provider = values.ia ? createClaudeCliProvider({ timeoutMs: 60_000 }) : null;
let calls = 0;
const sizes: Array<{ model: string; inputTokens: number }> = [];
const rung = (model: string): Rung => ({
  model,
  ai: {
    async generateObject(request: ObjectRequest) {
      const letters = `${request.system}${request.prompt}${JSON.stringify(request.schema)}`.length;
      sizes.push({ model, inputTokens: Math.round(letters / LETTERS_PER_TOKEN) });
      if (!provider || calls >= Number(values["max-calls"])) {
        throw new AiError("UPSTREAM", "Sin IA en esta medición.");
      }
      calls += 1;
      return provider.generateObject(request);
    },
  },
});

const usdOf = (model: string, inputTokens: number, outputTokens: number): number => {
  const price = ANTHROPIC_PRICES[model];
  return price ? estimateUsd(price, { inputTokens, outputTokens }) : Number.NaN;
};
const total: Record<"antes" | "ahora", Partial<Record<Verdict, number>>> = { antes: {}, ahora: {} };
const costs: Array<{ small: number; both: number }> = [];
for (const item of CASES) {
  const old = judgeCase(item, await before(item, plan()));
  sizes.length = 0;
  const { got, spent } = await after(item, plan(), [rung(values.small), rung(values.big)]);
  const now = judgeCase(item, got);
  total.antes[old] = (total.antes[old] ?? 0) + 1;
  total.ahora[now] = (total.ahora[now] ?? 0) + 1;
  let usd = 0;
  if (provider) {
    usd = spent.reduce(
      (sum, one) => sum + usdOf(one.model, one.input_tokens, one.output_tokens),
      0,
    );
    if (spent.length > 0) costs.push({ small: usd, both: usd });
  } else if (sizes.length > 0) {
    const [small = 0, big = 0] = sizes.map((one) =>
      usdOf(one.model, one.inputTokens, REPLY_TOKENS),
    );
    costs.push({ small, both: small + big });
  }
  const text =
    got.kind === "asked" ? `${got.text} [${got.options.join(" | ")}]` : JSON.stringify(got);
  console.log(`${old.padEnd(8)} → ${now.padEnd(8)} «${item.said}»\n    ${text.slice(0, 220)}`);
}
const mean = (list: number[]): string =>
  (list.reduce((sum, one) => sum + one, 0) / Math.max(1, list.length)).toFixed(4);
console.log("\nantes", total.antes, "\nahora", total.ahora);
console.log(
  provider
    ? `Llamadas ${calls}. A precio de API: USD ${mean(costs.map((one) => one.both))} por frase que llegó a la IA (${costs.length} de ${CASES.length}).`
    : `Llegarían a la IA ${costs.length} de ${CASES.length}. Estimado por frase: USD ${mean(costs.map((one) => one.small))} si alcanza el chico, USD ${mean(costs.map((one) => one.both))} si sigue al grande.`,
);
