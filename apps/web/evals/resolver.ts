/**
 * Las 30 frases de `resolver.json`, como las diría el arquitecto: qué hizo la app con cada una y cuánto
 * demoró.
 *
 *   node --conditions=react-server apps/web/evals/resolver.ts [--ia] [--max-calls 40]
 *
 * Sin `--ia` no llama a nadie: mide lo que contestan las reglas y calcula cuánto costaría lo que llega
 * a la IA, por el largo del pedido (4 letras por token) y la tabla de precios. Con `--ia` pregunta de
 * verdad, con la suscripción de la CLI `claude`, y mide el tiempo y los tokens reales. Se corre en el
 * Mac del dueño. Llegado el tope de llamadas, lo que falta sale como `sin medir`.
 *
 * El tiempo es solo el de entender: no cuenta la red, la base ni el dibujo. Con la CLI se suma lo que
 * demora en partir, que con la API no está.
 */
import { parseArgs } from "node:util";

import {
  AiError,
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";

import type { Rung } from "../lib/understand/solve/solver.ts";
import { CASES, judgeCase, runCase } from "./resolver-run.ts";

const { values } = parseArgs({
  options: {
    ia: { type: "boolean", default: false },
    small: { type: "string", default: "claude-haiku-5-5" },
    big: { type: "string", default: "claude-opus-5-5" },
    "max-calls": { type: "string", default: "40" },
  },
});
const limit = Number(values["max-calls"]);
if (!Number.isInteger(limit) || limit < 0) throw new Error("--max-calls lleva un número entero.");

/** Metas propuestas en docs/partes/asistente-general.md. */
const GOAL_MS = { rules: 2000, ai: 6000 };
const LETTERS_PER_TOKEN = 4;
/** Una respuesta con una pregunta y cuatro opciones. */
const REPLY_TOKENS = 250;

const provider = values.ia ? createClaudeCliProvider({ timeoutMs: 60_000 }) : null;
const usdOf = (model: string, inputTokens: number, outputTokens: number): number => {
  const price = ANTHROPIC_PRICES[model];
  return price ? estimateUsd(price, { inputTokens, outputTokens }) : Number.NaN;
};
let calls = 0;
let capped = false;
let asked: number[] = [];
const rung = (model: string): Rung => ({
  model,
  ai: {
    async generateObject(request: ObjectRequest) {
      if (!provider) {
        const letters = `${request.system}${request.prompt}${JSON.stringify(request.schema)}`;
        const tokens = Math.round(letters.length / LETTERS_PER_TOKEN);
        asked.push(usdOf(model, tokens, REPLY_TOKENS));
        throw new AiError("UPSTREAM", "Sin IA en esta medición.");
      }
      if (calls >= limit) {
        capped = true;
        throw new AiError("UPSTREAM", "Se llegó al tope de llamadas.");
      }
      calls += 1;
      const at = asked.push(0) - 1;
      const response = await provider.generateObject(request);
      asked[at] = usdOf(model, response.usage.inputTokens, response.usage.outputTokens);
      return response;
    },
  },
});
const ladder = [rung(values.small), rung(values.big)];

const totals = new Map<string, Record<string, number>>();
const times: Record<"rules" | "ai", number[]> = { rules: [], ai: [] };
let first = 0;
let all = 0;
let reached = 0;
// La primera vez carga módulos: se corre una antes, sin contarla ni llamar a la IA.
if (CASES[0]) await runCase(CASES[0]);
for (const item of CASES) {
  asked = [];
  capped = false;
  const start = performance.now();
  const got = await runCase(item, ladder);
  const ms = performance.now() - start;
  const verdict = capped ? "sin medir" : judgeCase(item, got, provider !== null);
  const path = asked.length > 0 ? "ai" : "rules";
  if (!capped) times[path].push(ms);
  if (asked.length > 0) {
    reached += 1;
    first += asked[0] ?? 0;
    all += asked.reduce((sum, usd) => sum + usd, 0);
  }
  const total = totals.get(item.group) ?? {};
  total[verdict] = (total[verdict] ?? 0) + 1;
  totals.set(item.group, total);
  const text =
    got.kind === "asked"
      ? `${got.text} [${got.options.join(" | ")}]`
      : got.kind === "did"
        ? `${got.commands.map(({ verb }) => verb).join(", ")}: ${got.said}`
        : got.kind;
  // Sin IA de verdad, lo que habría demorado con ella no se sabe.
  const time = path === "ai" && !provider ? `con IA ×${asked.length}` : `${ms.toFixed(0)} ms`;
  const slow = (path === "rules" || provider) && ms > GOAL_MS[path] ? " LENTO" : "";
  console.log(
    `${verdict.padEnd(9)} ${time.padStart(9)}${slow}  «${item.said}» (${item.group}, ${item.mode})\n` +
      `    debía: ${item.should}\n    hizo:  ${text.slice(0, 240)}`,
  );
}

const spread = (list: number[]): string => {
  const sorted = [...list].sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.ceil(part * sorted.length) - 1] ?? 0;
  return `mediana ${at(0.5).toFixed(0)} ms, la más lenta ${at(1).toFixed(0)} ms (${list.length} frases)`;
};
console.log();
for (const [group, total] of totals) console.log(group.padEnd(10), total);
if (times.rules.length > 0) console.log(`Sin IA: ${spread(times.rules)}`);
const mean = (usd: number): string => (usd / Math.max(1, reached)).toFixed(4);
if (provider) {
  if (times.ai.length > 0) console.log(`Con IA: ${spread(times.ai)}`);
  console.log(
    `Llamadas: ${calls} de ${limit}. A precio de API: USD ${mean(all)} por frase con IA.`,
  );
} else {
  console.log(
    `Llegan a la IA ${reached} de ${CASES.length}. Estimado por frase: USD ${mean(first)} si alcanza la primera llamada, USD ${mean(all)} si se hacen todas.`,
  );
}
