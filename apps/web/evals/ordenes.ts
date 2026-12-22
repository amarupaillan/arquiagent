/**
 * Prueba de órdenes cortas con el modelo real (usa la suscripción de la CLI `claude`, sin API):
 *
 *   node apps/web/evals/ordenes.ts [--model claude-haiku-5-5] [--effort low] [--set habladas] [--only 8,17] [--max-calls 70] [--out archivo.json] [--quiet] [--model-only]
 *
 * Pasa cada frase por lo mismo que la app: reglas, modelo chico, revisión y el cálculo real de
 * `plan-core`. Lo que importa es que las EQUIVOCADAS sean cero. Preguntar de más también es una
 * falla, pero no mueve nada, y una pregunta sin opciones para tocar no cuenta como buena.
 *
 * Con `ordenes.json` y `ordenes-habladas.json` se ajusta. `ordenes-nuevas.json` y
 * `ordenes-reserva.json` no se usan para ajustar: `--quiet` guarda el resultado sin mostrarlo.
 * `ordenes-reclamos.json` trae frases que no son una orden clara: ahí nada se puede mover solo.
 * `--model-only` se salta las reglas, para comparar modelos con todas las frases. Son frases
 * sintéticas: no reemplazan al arquitecto.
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
import kitchenL from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import kitchen from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import dining from "@arquiagent/plan-contract/fixtures/comedor-boveda.json" with { type: "json" };
import { canonicalJson } from "@arquiagent/plan-core";

import { interpretCommand, type Spent } from "../lib/understand/interpret.ts";
import { loadSkills, pickSkills } from "../lib/understand/knowledge.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import {
  type Answer,
  carryOut,
  type Level,
  understand,
  type Understood,
} from "../lib/understand/route.ts";
import type { PlanDoc, Selected, View } from "../lib/understand/types.ts";
import spoken from "./ordenes-habladas.json" with { type: "json" };
import fresh from "./ordenes-nuevas.json" with { type: "json" };
import complaints from "./ordenes-reclamos.json" with { type: "json" };
import reserved from "./ordenes-reserva.json" with { type: "json" };
import tuned from "./ordenes.json" with { type: "json" };

const PLANS = { "cocina-en-l": kitchenL, "cocina-simple": kitchen, "comedor-boveda": dining };
const SETS = {
  ajuste: tuned,
  nuevas: fresh,
  habladas: spoken,
  reserva: reserved,
  reclamos: complaints,
};

interface Case {
  /** Sin nombre: `cocina-en-l`. */
  plan?: keyof typeof PLANS;
  said: string;
  selected: string[];
  /** `ask`: hay que preguntar. `escalate`: pasar al lector grande. `no_change`: cualquiera de las dos. */
  expect: { commands: Command[] } | { control: string } | "ask" | "escalate" | "no_change";
  /** Otras respuestas igual de buenas. */
  also?: Command[][];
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
    effort: { type: "string", default: "low" },
    quiet: { type: "boolean", default: false },
    "model-only": { type: "boolean", default: false },
    only: { type: "string" },
    "max-calls": { type: "string", default: "70" },
    out: { type: "string" },
  },
});
const model = values.model;
const maxCalls = Number(values["max-calls"]);
const effort = values.effort as NonNullable<ObjectRequest["effort"]>;
const bank: { cases: unknown[]; extra?: { equipment: unknown[]; openings: unknown[] } } =
  SETS[values.set as keyof typeof SETS];

function load(name: keyof typeof PLANS): PlanDoc {
  const read = readPlan(structuredClone(PLANS[name]));
  if (!read.ok) throw new Error(read.detail);
  for (const item of (bank.extra?.equipment ?? []) as Equipment[]) {
    read.plan.equipment[item.id] = item;
  }
  for (const item of (bank.extra?.openings ?? []) as Opening[]) read.plan.openings[item.id] = item;
  return read.plan;
}
const view: View = { kind: "plan", rotation_deg: 0 };

const provider = createClaudeCliProvider({ timeoutMs: 60_000 });
let calls = 0;
const ai = {
  async generateObject(request: ObjectRequest) {
    if (calls >= maxCalls) throw new AiError("NOT_CONFIGURED", "Se acabaron las llamadas.");
    calls += 1;
    return provider.generateObject({ ...request, effort });
  },
};

/** Pegada y "a 0" es lo mismo. */
const flat = (command: Command): Command =>
  command.verb === "snap_to" && command.gap === 0 ? { ...command, gap: undefined } : command;
const same = (a: readonly Command[], b: readonly Command[]): boolean =>
  canonicalJson(a.map(flat)) === canonicalJson(b.map(flat));

function judge({ expect, also = [], offers = [] }: Case, got: Answer): Verdict {
  if (typeof expect === "object" && "control" in expect) {
    return got.kind === "control" && got.action === expect.control ? "right" : "wrong";
  }
  if (got.kind === "control") return "wrong";
  if (typeof expect === "object") {
    // Bien entendida, aunque el cálculo tenga que preguntar un detalle o avisar que no cabe.
    const good = [expect.commands, ...also];
    if (got.kind !== "escalate" && good.some((commands) => same(got.commands, commands))) {
      return "right";
    }
    return got.kind === "ops" ? "wrong" : "safe";
  }
  if (got.kind === "ops") return "wrong";
  if (got.kind === "question" && expect !== "escalate") {
    const offered = got.options.map((option) => option.command);
    const enough = offered.length > 1 || expect === "no_change";
    return enough && offers.every((command) => offered.some((other) => same([other], [command])))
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

async function modelOnly(
  input: Parameters<typeof understand>[0],
  deps: Parameters<typeof understand>[1],
): Promise<Understood> {
  const { spent, ...answer } = await interpretCommand(
    { ...input, ...(await deps.background()) },
    { ai, model, knowledge: (await deps.background()).knowledge },
  );
  if (answer.kind === "question") return { level: "interpret", commands: [], ...answer, spent };
  if (answer.kind === "cannot") return { level: "interpret", commands: [], ...answer, spent };
  if (answer.kind === "escalate") return { level: "escalate", ...answer, spent };
  const commands = answer.kind === "command" ? [answer.command] : answer.commands;
  return { ...carryOut(commands, "interpret", input, deps), spent };
}

async function run(item: Case, n: number): Promise<Row> {
  const doc = load(item.plan ?? "cocina-en-l");
  const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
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
  const input = { said: item.said, selected, doc, view, awaiting: null };
  const { spent, ...got } = await (values["model-only"] ? modelOnly : understand)(input, {
    resolve: planResolver,
    apply: planApplier,
    ai: { ai, model },
    taught: async () => null,
    background,
  });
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
