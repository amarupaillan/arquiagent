/**
 * Mide la lectura de terminaciones con la IA chica, con frases que las reglas no entienden completas.
 * Gasta de verdad: se corre a mano, desde `apps/web`.
 *
 *   AI_PROVIDER=claude-cli node evals/finishes.ts [--guides]
 *
 * `--guides` agrega las guías de `knowledge/` que están sin medir.
 */
import { resolve } from "node:path";

import { selectAiProvider } from "@arquiagent/ai-adapter";

import { systemFor } from "../lib/understand/guides.ts";
import { type Case, CASES, runFinish } from "./finishes-run.ts";

const GUIDES = process.argv.includes("--guides");
/** Solo la guía, sin el oficio: las dos juntas se miden con `medir.ts`. */
const OPTIONS = { trial: true, expert: false };
const ROOT = resolve(import.meta.dirname, "../../../knowledge");

const provider = selectAiProvider(process.env, { cliTimeoutMs: 40_000 })?.primary;
if (!provider) throw new Error("Falta AI_PROVIDER.");
const model = process.env.AI_MODEL_COMMAND || "claude-haiku-5-5";

async function measure(item: Case) {
  const { said } = item;
  const spent = { calls: 0, input: 0, output: 0 };
  const started = performance.now();
  const { verdict, text, rules } = await runFinish(
    item,
    async (request) => {
      const response = await provider!.generateObject({
        ...request,
        system: GUIDES
          ? await systemFor("finish", request.system, { said }, { ...OPTIONS, root: ROOT })
          : request.system,
      });
      spent.calls += 1;
      spent.input += response.usage.inputTokens;
      spent.output += response.usage.outputTokens;
      return response;
    },
    model,
  );
  return {
    said,
    rules,
    ok: verdict === "right",
    ms: Math.round(performance.now() - started),
    spent,
    answer: text.slice(0, 420),
  };
}

const results: Awaited<ReturnType<typeof measure>>[] = [];
const queue = [...CASES];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) results.push(await measure(next));
  }),
);
for (const item of results) console.log(JSON.stringify(item));
const sum = (of: (item: (typeof results)[number]) => number): number =>
  results.reduce((total, item) => total + of(item), 0);
console.log(
  `${sum((item) => Number(item.ok))} de ${results.length}; por frase: ${Math.round(sum((i) => i.spent.input) / results.length)} de entrada, ${Math.round(sum((i) => i.spent.output) / results.length)} de salida, ${Math.round(sum((i) => i.ms) / results.length)} ms`,
);
