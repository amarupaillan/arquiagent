/**
 * Prueba de órdenes cortas con el modelo real (usa la suscripción de la CLI `claude`, sin API):
 *
 *   node apps/web/evals/ordenes.ts [--model claude-haiku-5-5] [--only 8,17] [--max-calls 70] [--out archivo.json]
 *
 * Pasa cada frase de `ordenes.json` por las reglas y, si no alcanzan, por el modelo chico. Lo que
 * importa es que las órdenes EQUIVOCADAS sean cero: preguntar de más o pasar al lector grande solo
 * cuesta tiempo. Las frases son sintéticas: no reemplazan probar con el arquitecto.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";
import type { Equipment, Opening } from "@arquiagent/ops-schema";
import { type Command, readPlan } from "@arquiagent/plan-contract";
import base from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import { canonicalJson } from "@arquiagent/plan-core";

import { interpretCommand, type Spent } from "../lib/understand/interpret.ts";
import { loadSkills, pickSkills } from "../lib/understand/knowledge.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { quickCommand } from "../lib/understand/quick.ts";
import type { Selected, View } from "../lib/understand/types.ts";
import bank from "./ordenes.json" with { type: "json" };

interface Case {
  said: string;
  selected: string[];
  /** `ask`: hay que preguntar. `escalate`: pasar al lector grande. `no_change`: cualquiera de las dos. */
  expect: { commands: Command[] } | { control: string } | "ask" | "escalate" | "no_change";
  note?: string;
}
type Got =
  | { kind: "commands"; commands: Command[] }
  | { kind: "control"; action: string }
  | { kind: "question"; text: string; options: { label: string }[] }
  | { kind: "escalate"; reason: string };
/** `safe`: no era lo esperado, pero no cambia nada en el plano. */
type Verdict = "right" | "safe" | "wrong" | "skipped";

const { values } = parseArgs({
  options: {
    model: { type: "string", default: "claude-haiku-5-5" },
    only: { type: "string" },
    "max-calls": { type: "string", default: "70" },
    out: { type: "string" },
  },
});
const model = values.model;
const maxCalls = Number(values["max-calls"]);

const read = readPlan(structuredClone(base));
if (!read.ok) throw new Error(read.detail);
const doc = read.plan;
for (const item of bank.extra.equipment as Equipment[]) doc.equipment[item.id] = item;
for (const item of bank.extra.openings as Opening[]) doc.openings[item.id] = item;
const view: View = { kind: "plan", rotation_deg: 0 };
const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));

const provider = createClaudeCliProvider({ timeoutMs: 60_000 });
let calls = 0;
const ai = {
  generateObject(request: ObjectRequest) {
    calls += 1;
    return provider.generateObject(request);
  },
};

function judge(expect: Case["expect"], got: Got): Verdict {
  if (typeof expect === "object" && "commands" in expect) {
    if (got.kind === "commands") {
      return canonicalJson(got.commands) === canonicalJson(expect.commands) ? "right" : "wrong";
    }
    return got.kind === "control" ? "wrong" : "safe";
  }
  if (typeof expect === "object") {
    return got.kind === "control" && got.action === expect.control ? "right" : "wrong";
  }
  if (got.kind === "commands" || got.kind === "control") return "wrong";
  const wanted = { ask: "question", escalate: "escalate", no_change: got.kind }[expect];
  return got.kind === wanted ? "right" : "safe";
}

interface Row {
  n: number;
  case: Case;
  level: "quick" | "interpret";
  verdict: Verdict;
  got: Got | null;
  spent: Spent | null;
}

async function run(item: Case, n: number): Promise<Row> {
  const selected: Selected[] = item.selected.map((id) => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`La frase ${n} usa una pieza que no existe: ${id}`);
    return { id, type: piece.type, label: piece.name };
  });
  const quick = quickCommand(item.said, { selected, doc, view, awaiting: null });
  if (quick.kind !== "unsure") {
    const got: Got =
      quick.kind === "command"
        ? { kind: "commands", commands: [quick.command] }
        : quick.kind === "question"
          ? quick
          : { kind: "control", action: quick.action };
    return { n, case: item, level: "quick", verdict: judge(item.expect, got), got, spent: null };
  }
  if (calls >= maxCalls) {
    return { n, case: item, level: "interpret", verdict: "skipped", got: null, spent: null };
  }
  const knowledge = await loadSkills(
    pickSkills({ surface: "plan", said: item.said, types: selected.map((piece) => piece.type) }),
    resolve(import.meta.dirname, "../../../knowledge"),
  );
  const { spent, ...answer } = await interpretCommand(
    { said: item.said, selected, doc, view, similar: [], lessons: [] },
    { ai, model, knowledge },
  );
  const got: Got =
    answer.kind === "command"
      ? { kind: "commands", commands: [answer.command] }
      : answer.kind === "commands"
        ? { kind: "commands", commands: answer.commands }
        : answer;
  return { n, case: item, level: "interpret", verdict: judge(item.expect, got), got, spent };
}

const only = values.only?.split(",").map(Number);
const queue = (bank.cases as Case[])
  .map((item, index) => ({ item, n: index + 1 }))
  .filter(({ n }) => !only || only.includes(n));
const rows: Row[] = [];
// Dos a la vez: es el tope que comparte la suscripción (D44).
await Promise.all(
  [0, 1].map(async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const row = await run(next.item, next.n);
      rows.push(row);
      const seconds = row.spent ? ` ${(row.spent.ms / 1000).toFixed(1)} s x${row.spent.calls}` : "";
      console.log(`${row.verdict.padEnd(7)} #${row.n} [${row.level}${seconds}] «${row.case.said}»`);
      if (row.verdict !== "right") {
        console.log(`   esperaba ${JSON.stringify(row.case.expect)}`);
        console.log(`   respondió ${JSON.stringify(row.got)}`);
      }
    }
  }),
);
rows.sort((a, b) => a.n - b.n);

const count = (verdict: Verdict, level?: Row["level"]): number =>
  rows.filter((row) => row.verdict === verdict && (!level || row.level === level)).length;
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

console.log(`
Modelo ${model} · ${rows.length} frases sintéticas
Correctas ${count("right")} (${count("right", "quick")} sin IA) · sin cambio aunque no era lo esperado ${count("safe")} · EQUIVOCADAS ${count("wrong")} · saltadas ${count("skipped")}
Llamadas ${calls} para ${asked.length} frases · mediana ${at(0.5)} · p90 ${at(0.9)} · máximo ${at(1)}
Tokens ${tokens.inputTokens} de entrada (con caché) y ${tokens.outputTokens} de salida
A precio de API: USD ${usd.toFixed(5)} en total, USD ${(usd / Math.max(1, asked.length)).toFixed(6)} por frase`);

if (values.out) {
  writeFileSync(values.out, `${JSON.stringify({ model, calls, tokens, usd, rows }, null, 2)}\n`);
}
process.exitCode = count("wrong") > 0 ? 1 : 0;
