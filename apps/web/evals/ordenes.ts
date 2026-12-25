/**
 * Prueba de órdenes cortas con el modelo real (usa la suscripción de la CLI `claude`, sin API):
 *
 *   node apps/web/evals/ordenes.ts [--model claude-haiku-5-5] [--effort low] [--set habladas] [--only 8,17] [--max-calls 70] [--out archivo.json] [--quiet] [--model-only] [--no-guides]
 *
 * Pasa cada frase por lo mismo que la app: reglas, modelo chico, revisión y el cálculo real de
 * `plan-core`. Lo que importa es que las EQUIVOCADAS sean cero. Preguntar de más también es una
 * falla, pero no mueve nada, y una pregunta sin opciones para tocar no cuenta como buena.
 *
 * Con `ordenes.json` y `ordenes-habladas.json` se ajusta. `ordenes-nuevas.json` y
 * `ordenes-reserva.json` no se usan para ajustar: `--quiet` guarda el resultado sin mostrarlo.
 * `ordenes-reclamos.json` trae frases que no son una orden clara: ahí nada se puede mover solo.
 * `ordenes-objetos.json` son piezas nuevas descritas con palabras, y otras formas de cambiarlas o
 * sacarlas: con ellas se eligió el modelo de cada pedido.
 * `--no-guides` corre sin las guías de `knowledge/`, para ver cuánto aportan.
 * `--model-only` se salta las reglas, para comparar modelos con todas las frases. Son frases
 * sintéticas: no reemplazan al arquitecto.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  AiError,
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";

import type { Answer } from "../lib/understand/route.ts";
import { type Bank, type Case, type Row, runOrder, SETS, type Verdict } from "./ordenes-run.ts";

const { values } = parseArgs({
  options: {
    model: { type: "string", default: "claude-haiku-5-5" },
    set: { type: "string", default: "ajuste" },
    effort: { type: "string", default: "low" },
    quiet: { type: "boolean", default: false },
    "model-only": { type: "boolean", default: false },
    "no-guides": { type: "boolean", default: false },
    only: { type: "string" },
    "max-calls": { type: "string", default: "70" },
    out: { type: "string" },
  },
});
const model = values.model;
const maxCalls = Number(values["max-calls"]);
const effort = values.effort as NonNullable<ObjectRequest["effort"]>;
const bank: Bank = SETS[values.set as keyof typeof SETS];

const provider = createClaudeCliProvider({ timeoutMs: 60_000 });
let calls = 0;
const ask = async (request: ObjectRequest) => {
  if (calls >= maxCalls) throw new AiError("NOT_CONFIGURED", "Se acabaron las llamadas.");
  calls += 1;
  return provider.generateObject({ ...request, effort });
};

const only = values.only?.split(",").map(Number);
const queue = (bank.cases as Case[])
  .map((item, index) => ({ item, n: index + 1 }))
  .filter(({ n }) => !only || only.includes(n));
const rows: Row[] = [];
// Dos a la vez: es el tope que comparte la suscripción (D44).
await Promise.all(
  [0, 1].map(async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const row = await runOrder(next.item, next.n, {
        bank,
        ask,
        model,
        modelOnly: values["model-only"],
        guides: !values["no-guides"],
      });
      rows.push(row);
      const seconds = row.spent ? ` ${(row.spent.ms / 1000).toFixed(1)} s x${row.spent.calls}` : "";
      if (values.quiet) continue;
      console.log(`${row.verdict.padEnd(7)} #${row.n} [${row.level}${seconds}] «${row.case.said}»`);
      if (row.verdict !== "right") {
        console.log(`   esperaba ${JSON.stringify(row.case.expect)}`);
        console.log(`   respondió ${JSON.stringify(row.got)}`);
      }
    }
  }),
);
rows.sort((a, b) => a.n - b.n);

const count = (verdict: Verdict): number => rows.filter((row) => row.verdict === verdict).length;
const clear = rows.filter((row) => typeof row.case.expect === "object");
/** Frases claras en las que no hizo lo pedido: preguntó algo que ya estaba dicho, o la pasó. */
const overAsked = clear.filter((row) => row.verdict === "safe").length;
/** Bien entendidas, pero el cálculo pregunta un detalle o avisa que no se puede. */
const planned = (kind: Answer["kind"]): number =>
  clear.filter((row) => row.verdict === "right" && row.got?.kind === kind).length;
const alone = rows.filter((row) => row.verdict === "right" && row.level === "quick").length;
const asked = rows.flatMap((row) => (row.spent ? [row.spent] : []));
const times = asked.map((spent) => spent.ms).sort((a, b) => a - b);
const at = (part: number): string =>
  times.length === 0
    ? "-"
    : `${((times[Math.min(times.length - 1, Math.floor(times.length * part))] ?? 0) / 1000).toFixed(1)} s`;
const tokens = {
  inputTokens: asked.reduce((sum, spent) => sum + spent.input_tokens, 0),
  outputTokens: asked.reduce((sum, spent) => sum + spent.output_tokens, 0),
};
const price = ANTHROPIC_PRICES[model];
const usd = price ? estimateUsd(price, tokens) : Number.NaN;

/** Preguntas propias (no del cálculo) que dejan a la persona sin nada que tocar. */
const bare = rows.filter(
  ({ got }) => got?.kind === "question" && got.commands.length === 0 && got.options.length < 2,
).length;

const report = `
Modelo ${model} (${effort}) · conjunto ${values.set} · ${rows.length} frases sintéticas
Correctas ${count("right")} (${alone} sin IA) · sin cambio aunque no era lo esperado ${count("safe")} · EQUIVOCADAS ${count("wrong")} · saltadas ${count("skipped")}
Frases claras ${clear.length}: preguntó o pasó de más ${overAsked} · entendidas pero el cálculo pregunta ${planned("question")} o no puede ${planned("cannot")} · preguntas sin opciones ${bare}
Llamadas ${calls} para ${asked.length} frases · mediana ${at(0.5)} · p90 ${at(0.9)} · máximo ${at(1)}
Tokens ${tokens.inputTokens} de entrada (con caché) y ${tokens.outputTokens} de salida
A precio de API: USD ${usd.toFixed(5)} en total, USD ${(usd / Math.max(1, asked.length)).toFixed(6)} por frase`;
if (!values.quiet) console.log(report);

if (values.out) {
  writeFileSync(
    values.out,
    `${JSON.stringify({ model, effort, calls, tokens, usd, report, rows }, null, 2)}\n`,
  );
}
if (!values.quiet) process.exitCode = count("wrong") > 0 ? 1 : 0;
