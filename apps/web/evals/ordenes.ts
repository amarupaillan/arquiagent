/**
 * Prueba de órdenes cortas con el modelo real (usa la suscripción de la CLI `claude`, sin API):
 *
 *   node apps/web/evals/ordenes.ts [--model claude-haiku-5-5] [--set nuevas] [--only 8,17] [--max-calls 70] [--out archivo.json]
 *
 * Pasa cada frase por lo mismo que la app: reglas, modelo chico, revisión y el cálculo real de
 * `plan-core`. Lo que importa es que las EQUIVOCADAS sean cero; preguntar de más también es una
 * falla, pero no mueve nada. `ordenes.json` es el banco con que se ajustó; `ordenes-nuevas.json`
 * (`--set nuevas`) no se usa para ajustar. Son frases sintéticas: no reemplazan al arquitecto.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  AiError,
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
} from "@arquiagent/ai-adapter";
import type { Equipment, Opening } from "@arquiagent/ops-schema";
import { type Command, readPlan } from "@arquiagent/plan-contract";
import base from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import { canonicalJson } from "@arquiagent/plan-core";

import type { Spent } from "../lib/understand/interpret.ts";
import { loadSkills, pickSkills } from "../lib/understand/knowledge.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import { type Answer, type Level, understand } from "../lib/understand/route.ts";
import type { Selected, View } from "../lib/understand/types.ts";
import fresh from "./ordenes-nuevas.json" with { type: "json" };
import tuned from "./ordenes.json" with { type: "json" };

interface Case {
  said: string;
  selected: string[];
  /** `ask`: hay que preguntar. `escalate`: pasar al lector grande. `no_change`: cualquiera de las dos. */
  expect: { commands: Command[] } | { control: string } | "ask" | "escalate" | "no_change";
  /** Con `ask`: órdenes que tienen que estar entre las opciones. */
  offers?: Command[];
  note?: string;
}
/** `safe`: no era lo esperado, pero no cambia nada en el plano. */
type Verdict = "right" | "safe" | "wrong" | "skipped";

const { values } = parseArgs({
  options: {
    model: { type: "string", default: "claude-haiku-5-5" },
    set: { type: "string", default: "ajuste" },
    only: { type: "string" },
    "max-calls": { type: "string", default: "70" },
    out: { type: "string" },
  },
});
const model = values.model;
const maxCalls = Number(values["max-calls"]);
const bank = values.set === "nuevas" ? fresh : tuned;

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
  async generateObject(request: ObjectRequest) {
    if (calls >= maxCalls) throw new AiError("NOT_CONFIGURED", "Se acabaron las llamadas.");
    calls += 1;
    return provider.generateObject(request);
  },
};

const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);

function judge({ expect, offers = [] }: Case, got: Answer): Verdict {
  if (typeof expect === "object" && "control" in expect) {
    return got.kind === "control" && got.action === expect.control ? "right" : "wrong";
  }
  if (got.kind === "control") return "wrong";
  if (typeof expect === "object") {
    // Bien entendida, aunque el cálculo tenga que preguntar un detalle o avisar que no cabe.
    if (got.kind !== "escalate" && same(got.commands, expect.commands)) return "right";
    return got.kind === "ops" ? "wrong" : "safe";
  }
  if (got.kind === "ops") return "wrong";
  if (got.kind === "question" && expect !== "escalate") {
    const offered = got.options.map((option) => option.command);
    return offers.every((command) => offered.some((other) => same(other, command)))
      ? "right"
      : "safe";
  }
  return got.kind === "escalate" && expect !== "ask" ? "right" : "safe";
}

interface Row {
  n: number;
  case: Case;
  level: Level;
  verdict: Verdict;
  got: Answer | null;
  spent: Spent | null;
}

async function run(item: Case, n: number): Promise<Row> {
  const selected: Selected[] = item.selected.map((id) => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`La frase ${n} usa una pieza que no existe: ${id}`);
    return { id, type: piece.type, label: piece.name };
  });
  const background = async () => ({
    similar: [],
    lessons: [],
    knowledge: await loadSkills(
      pickSkills({ surface: "plan", said: item.said, types: selected.map((piece) => piece.type) }),
      resolve(import.meta.dirname, "../../../knowledge"),
    ),
  });
  const { spent, ...got } = await understand(
    { said: item.said, selected, doc, view, awaiting: null },
    {
      resolve: planResolver,
      apply: planApplier,
      ai: { ai, model },
      taught: async () => null,
      background,
    },
  );
  // Sin IA no se sabe qué habría contestado: no cuenta ni como acierto ni como falla.
  if (got.kind === "escalate" && got.reason === "ai_unavailable") {
    return { n, case: item, level: "interpret", verdict: "skipped", got, spent };
  }
  return { n, case: item, level: got.level, verdict: judge(item, got), got, spent };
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

console.log(`
Modelo ${model} · conjunto ${values.set} · ${rows.length} frases sintéticas
Correctas ${count("right")} (${alone} sin IA) · sin cambio aunque no era lo esperado ${count("safe")} · EQUIVOCADAS ${count("wrong")} · saltadas ${count("skipped")}
Frases claras ${clear.length}: preguntó o pasó de más ${overAsked} · entendidas pero el cálculo pregunta ${planned("question")} o no puede ${planned("cannot")}
Llamadas ${calls} para ${asked.length} frases · mediana ${at(0.5)} · p90 ${at(0.9)} · máximo ${at(1)}
Tokens ${tokens.inputTokens} de entrada (con caché) y ${tokens.outputTokens} de salida
A precio de API: USD ${usd.toFixed(5)} en total, USD ${(usd / Math.max(1, asked.length)).toFixed(6)} por frase`);

if (values.out) {
  writeFileSync(values.out, `${JSON.stringify({ model, calls, tokens, usd, rows }, null, 2)}\n`);
}
process.exitCode = count("wrong") > 0 ? 1 : 0;
