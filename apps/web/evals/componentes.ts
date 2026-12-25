/**
 * Mide la guía `componentes`: las mismas frases, sin ella y con ella, y dice si entra.
 *
 *   node apps/web/evals/componentes.ts [--times 3] [--model claude-haiku-5-5] [--only 1,4]
 *     [--max-calls 150] [--out archivo.json] [--quiet] [--dry]
 *
 * Usa la suscripción de la CLI `claude`, en el Mac del dueño. Las frases están en `componentes.json`;
 * salvo la primera, son inventadas, y todas llegan a la IA. `--quiet` no muestra las de reserva, para ajustar sin mirarlas.
 * `--dry` no llama a nadie: dice cuáles llegan a la IA.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { ANTHROPIC_PRICES, createClaudeCliProvider, estimateUsd } from "@arquiagent/ai-adapter";

import { systemFor } from "../lib/understand/guides.ts";
import { type Case, CASES, type Compared, decide, judge, runCase } from "./componentes-run.ts";

const { values } = parseArgs({
  options: {
    times: { type: "string", default: "3" },
    model: { type: "string", default: "claude-haiku-5-5" },
    only: { type: "string" },
    "max-calls": { type: "string", default: "150" },
    out: { type: "string" },
    quiet: { type: "boolean", default: false },
    dry: { type: "boolean", default: false },
  },
});
const { model } = values;
const only = values.only?.split(",").map(Number);
const cases = CASES.map((item, index) => ({ item, n: index + 1 })).filter(
  ({ n }) => !only || only.includes(n),
);
const TOOL = "change_piece";
const ROOT = resolve(import.meta.dirname, "../../../knowledge");

class Reached extends Error {}
if (values.dry) {
  for (const { item, n } of cases) {
    let who = "las reglas";
    try {
      const { kind } = await runCase(
        item,
        async (r) => Promise.reject(new Reached(r.toolName)),
        model,
      );
      who += ` (${kind})`;
    } catch (error) {
      if (!(error instanceof Reached)) throw error;
      who = error.message === TOOL ? "la IA" : `otra llamada (${error.message})`;
    }
    console.log(`${n}. ${item.said} → ${who}`);
  }
  process.exit(0);
}

const cli = createClaudeCliProvider({ timeoutMs: 60_000 });
const price = ANTHROPIC_PRICES[model];
const spent = { without: tally(), with: tally() };
let calls = 0;
function tally() {
  return { calls: 0, input: 0, output: 0, usd: 0, ms: 0 };
}

async function answer(item: Case, guided: boolean) {
  const count = guided ? spent.with : spent.without;
  const started = performance.now();
  const got = await runCase(
    item,
    async (request) => {
      if (calls >= Number(values["max-calls"])) throw new Error("Se llegó al tope de llamadas.");
      calls += 1;
      const system =
        guided && request.toolName === TOOL
          ? await systemFor(
              "component",
              request.system,
              {},
              { trial: true, expert: false, root: ROOT },
            )
          : request.system;
      const response = await cli.generateObject({ ...request, system });
      count.calls += 1;
      count.input += response.usage.inputTokens;
      count.output += response.usage.outputTokens;
      count.usd += price ? estimateUsd(price, response.usage) : 0;
      return response;
    },
    model,
  );
  count.ms += performance.now() - started;
  // Sin respuesta de la IA no hay nota: contarla como falla ensuciaría la comparación.
  if (got.spent && got.spent.output_tokens === 0) throw new Error("La IA no contestó.");
  return { verdict: judge(item, got), got };
}

const rows: (Compared & { n: number; said: string; answers: unknown[] })[] = [];
for (const { item, n } of cases) {
  const before: Compared["before"][number][] = [];
  const after: Compared["after"][number][] = [];
  const answers: unknown[] = [];
  for (let time = 0; time < Number(values.times); time += 1) {
    for (const guided of [false, true]) {
      const { verdict, got } = await answer(item, guided);
      (guided ? after : before).push(verdict);
      answers.push({ guided, verdict, got });
    }
  }
  const held = item.held ?? false;
  rows.push({ n, said: item.said, held, before, after, answers });
  if (!values.quiet || !held) {
    console.log(`${n}. ${item.said}\n   sin: ${before.join(", ")}\n   con: ${after.join(", ")}`);
  }
}
if (values.out) writeFileSync(values.out, JSON.stringify(rows, null, 2));
for (const [name, { calls: made, input, output, usd, ms }] of [
  ["Sin la guía", spent.without],
  ["Con la guía", spent.with],
] as const) {
  const each = rows.length * Number(values.times);
  console.log(
    `${name}: ${made} llamadas, ${input} tokens de entrada y ${output} de salida, USD ${usd.toFixed(3)} a precio de API, ${Math.round(ms / each)} ms por frase.`,
  );
}
const { enters, reasons } = decide(rows);
console.log(enters ? "La guía entra." : `La guía no entra: ${reasons.join("; ")}.`);
