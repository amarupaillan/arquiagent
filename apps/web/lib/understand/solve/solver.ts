import { AiError, type ObjectRequest, type ObjectResponse } from "@arquiagent/ai-adapter";
import type { Command, Hit } from "@arquiagent/plan-contract";
import {
  applySceneOps,
  materialOf,
  rankMaterials,
  type SceneDoc,
  type SceneOp,
  spacesOf,
  targetParts,
} from "@arquiagent/scene-core";

import { DailyLimitError } from "../../costs/shared.ts";
import { type CheckInput, fitsAsOption, judge } from "../check.ts";
import type { Spent } from "../interpret.ts";
import { labelOf } from "../labels.ts";
import { mentioned, piecesOf } from "../pieces.ts";
import type { Example } from "../prompt.ts";
import { buildCommandRetry } from "../prompt.ts";
import { plain, readingsMm, tokenize } from "../quantities.ts";
import { toCommand } from "../reply.ts";
import { carryOut } from "../route.ts";
import type { Applier, Resolver } from "../types.ts";
import { closestWay, nearest, type NearInput } from "./nearest.ts";
import { buildSolvePrompt, SOLVE_SYSTEM } from "./prompt.ts";
import { SOLVE_JSON_SCHEMA, SolveReply, type Step } from "./reply.ts";
import type { Solved, Turn, Way } from "./types.ts";

export interface SolveInput extends Omit<NearInput, "inScene"> {
  mode: "plano" | "maqueta" | "render";
  hit?: Hit | undefined;
  scene: SceneDoc;
  turns: readonly Turn[];
  lessons: readonly string[];
  similar?: readonly Example[];
}

/** Un modelo de la escalera, del más barato al más capaz. */
export interface Rung {
  ai: { generateObject(request: ObjectRequest): Promise<ObjectResponse> };
  model: string;
}

export interface SolveDeps {
  /** Vacía: no hay IA configurada, o es la demostración. */
  ladder: readonly Rung[];
  resolve: Resolver;
  apply: Applier;
  clock?: () => number;
}

/** `by`: quién lo resolvió. `limited`: se llegó al tope del día. */
export type SolveResult = Solved & {
  by: "rules" | "ai";
  limited: boolean;
  spent: Spent[];
};

const MAX_TOKENS = 1500;
/** El chico solo decide si está seguro; si no, lo mira el grande. */
const SURE = 0.75;
const MIN = 0.5;

export const LIMIT_TEXT =
  "Hoy ya se llegó al tope de gasto en IA; mañana vuelve. Mientras tanto, esto sí lo puedo hacer:";

/**
 * Busca cómo resolver lo que las reglas no entendieron o no pudieron hacer. Primero lo que se sabe
 * sin gastar (cuánto sí cabe), después el modelo chico, después el grande con el plano y lo
 * conversado. Lo que contestan se revisa con el mismo cálculo de siempre: van todos los pasos o
 * ninguno, y lo que no es literalmente lo que pidió se pregunta o se dice. Si nada sirve quedan las
 * opciones más parecidas. No cambia ni guarda nada.
 */
export async function solve(input: SolveInput, deps: SolveDeps): Promise<SolveResult> {
  const spent: Spent[] = [];
  const near: NearInput = { ...input, inScene: input.mode !== "plano" };
  const fits = closestWay(near, deps.resolve);
  if (fits) return { kind: "ask", ...fits, by: "rules", limited: false, spent };

  let limited = false;
  for (const [at, rung] of deps.ladder.entries()) {
    try {
      const last = at === deps.ladder.length - 1;
      const solved = await consult(input, rung, deps, spent, last);
      if (solved) return { ...solved, by: "ai", limited: false, spent };
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      // Sin registro de costo no se sigue gastando.
      if (error.code === "COST_LEDGER_FAILED") throw error;
      if (error instanceof DailyLimitError) {
        limited = true;
        break;
      }
    }
  }
  const { text, options } = nearest(near, deps.resolve);
  return {
    kind: "ask",
    text: limited ? `${LIMIT_TEXT} ${text}` : text,
    options,
    by: "rules",
    limited,
    spent,
  };
}

/** Le pregunta a un modelo. El grande tiene una segunda oportunidad, con el error exacto. */
async function consult(
  input: SolveInput,
  { ai, model }: Rung,
  deps: SolveDeps,
  spent: Spent[],
  last: boolean,
): Promise<Solved | null> {
  const clock = deps.clock ?? (() => performance.now());
  const prompt = buildSolvePrompt({ ...input, similar: input.similar ?? [] });
  let next = prompt;
  for (let attempt = 1; attempt <= (last ? 2 : 1); attempt += 1) {
    const started = clock();
    const log = (tokens: { inputTokens: number; outputTokens: number }, used = model): void => {
      spent.push({
        model: used,
        calls: 1,
        input_tokens: tokens.inputTokens,
        output_tokens: tokens.outputTokens,
        ms: Math.round(clock() - started),
      });
    };
    let output: unknown;
    try {
      const response = await ai.generateObject({
        model,
        system: SOLVE_SYSTEM,
        prompt: next,
        schema: SOLVE_JSON_SCHEMA,
        toolName: "solve_request",
        maxTokens: MAX_TOKENS,
        effort: "low",
      });
      log(response.usage, response.model);
      output = response.output;
    } catch (error) {
      if (error instanceof AiError && !(error instanceof DailyLimitError)) {
        if (error.usage) log(error.usage);
        if (error.code === "BAD_OUTPUT") {
          next = buildCommandRetry(prompt, null, ["No cumplía el formato pedido."]);
          continue;
        }
      }
      throw error;
    }
    const read = readSolution(output, input, deps, last ? MIN : SURE);
    if (read.ok) return read.value;
    next = buildCommandRetry(prompt, output, read.problems);
  }
  return null;
}

type Read = { ok: true; value: Solved } | { ok: false; problems: string[] };
const bad = (...problems: string[]): Read => ({ ok: false, problems: [...new Set(problems)] });

/** Pasa lo que contestó la IA a algo que se puede hacer o tocar. Exportada para probarla sola. */
export function readSolution(
  output: unknown,
  input: SolveInput,
  deps: Pick<SolveDeps, "resolve" | "apply">,
  enough: number = MIN,
): Read {
  const parsed = SolveReply.safeParse(output);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return bad(`${issue?.path.join(".") ?? ""}: ${issue?.message ?? "forma inválida"}`);
  }
  const { steps, question, differs, confidence } = parsed.data;
  if (steps.length > 0 && question) return bad("Pusiste steps y question a la vez: elige uno.");
  if (confidence < enough) return bad("No estás seguro: pregunta con opciones para tocar.");

  if (question) {
    const options = distinct(
      question.options.flatMap((option): Way[] => {
        if (option.kind === "say") return [{ label: option.say, say: option.say }];
        const read = readSteps([option], input, deps);
        return read.ok && read.value.kind === "do" ? [wayOf(read.value, input)] : [];
      }),
    );
    if (options.length === 0) return bad("Ninguna de las opciones se puede hacer en este plano.");
    return { ok: true, value: { kind: "ask", text: question.text, options } };
  }

  if (steps.length === 0) return bad("No pusiste pasos ni pregunta.");
  const read = readSteps(steps, input, deps);
  if (!read.ok || read.value.kind !== "do") return read;
  const done = { ...read.value, differs };
  if (differs === null && isLiteral(done, input)) return { ok: true, value: done };

  // No es literalmente lo que dijo: se le muestra antes, y él decide.
  const [step, another] = steps;
  if (step && !another) {
    const text = differs ?? "¿Es esto lo que quiere?";
    return { ok: true, value: { kind: "ask", text, options: [wayOf(done, input)] } };
  }
  // Varias órdenes del plano quedan juntas en azul: aceptarlas ya es decidir. Con terminaciones, que
  // se ponen al tiro, tiene que ser lo que pidió.
  if (done.ops.length === 0) {
    const said = differs ?? "Es lo más parecido que encontré. Revíselo antes de aceptar.";
    return { ok: true, value: { ...done, differs: said } };
  }
  if (done.commands.length === 0) {
    const text = differs ?? "¿Es esto lo que quiere?";
    return { ok: true, value: { kind: "ask", text, options: [wayOf(done, input)] } };
  }
  return bad("Junta solo lo que él pidió con sus palabras, o pregunta con opciones.");
}

type Done = Extract<Solved, { kind: "do" }>;

/** Revisa todos los pasos juntos, cada uno sobre lo que dejó el anterior. Uno malo los bota todos. */
function readSteps(
  steps: readonly Step[],
  input: SolveInput,
  deps: Pick<SolveDeps, "resolve" | "apply">,
): Read {
  const { doc, view, scene, mode } = input;
  const said = plain([...input.turns.map((turn) => turn.said), input.said].join(" . "));
  const commands: Command[] = [];
  const ops: SceneOp[] = [];
  const problems: string[] = [];
  const known = targetsOf(input);
  for (const step of steps) {
    if (step.kind === "plan") {
      const read = toCommand(step.command, said, input.hit);
      if (!read.ok) problems.push(read.problem);
      else if (missing(read.command, input))
        problems.push(`No hay ninguna pieza "${missing(read.command, input)}".`);
      else commands.push(read.command);
      continue;
    }
    if (mode === "plano") problems.push("En el plano no se ven las terminaciones.");
    else if (!known(step.target)) problems.push(`No existe el target "${step.target}".`);
    else if (step.kind === "clear") ops.push({ op: "finish.clear", target: step.target });
    else if (!materialOf(step.material) || step.material === "sin_definir") {
      problems.push(`No existe el material "${step.material}".`);
    } else {
      const { target, material, up_to_mm } = step;
      const finish = { material, ...(up_to_mm === undefined ? {} : { up_to_z: up_to_mm }) };
      ops.push({ op: "finish.set", target, finish });
    }
  }
  if (problems.length > 0) return bad(...problems);

  const text: string[] = [];
  if (commands.length > 0) {
    if (refuses(commands, input)) return bad("Eso contradice lo que dijo.");
    const got = carryOut(commands, "interpret", { doc, view }, deps);
    if (got.kind === "cannot") return bad(got.message);
    if (got.kind !== "ops") {
      return bad(got.kind === "question" ? `Falta un dato: ${got.text}` : "Esos pasos no calzan.");
    }
    if (got.ops.length === 0) return bad("Eso ya está así: no cambia nada.");
    text.push(got.said);
  }
  if (ops.length > 0) {
    if (NO_FINISH.test(plain(input.said))) return bad("Dijo que no: pregúntale qué quiere.");
    const applied = applySceneOps(scene, ops);
    if (!applied.ok) return bad(applied.message);
    text.push(...ops.map((op) => finishText(op, input)));
  }
  return { ok: true, value: { kind: "do", commands, ops, said: text.join(" "), differs: null } };
}

const checkOf = (input: SolveInput): CheckInput => ({
  doc: input.doc,
  view: input.view,
  said: input.said,
  selected: input.selected,
  hitId: input.hit?.entity_id,
  lessons: input.lessons,
});

/** Lo contrario de lo que pidió: "no borre la puerta" no se vuelve borrarla. */
const refuses = (commands: readonly Command[], input: SolveInput): boolean =>
  commands.some(
    (command) =>
      (command.verb === "delete" ||
        NEGATED.test(plain(input.said)) ||
        (input.turns.length === 0 && /^\s*no\b/.test(plain(input.said)))) &&
      !fitsAsOption(command, checkOf(input)),
  );
/** "No corra el mesón". "No, más a la derecha" corrige, y eso sí pide algo. */
const NEGATED =
  /\b(?:no|tampoco|nunca) (?:(?:le|les|la|lo|las|los|me|se) )*(?:corr|muev|mov|gir|rot|bot|borr|elimin|sac|saqu|quit|agreg|agregu|pon|cambi|hag|achi|agrand|acerc|acerq|alej|sub|baj|duplic|copi|toc|toq)/;
/** "No le ponga cerámica a los muros". */
const NO_FINISH =
  /\b(?:no|tampoco|nunca) (?:(?:le|les|la|lo|las|los|me|se) )*(?:pon|quier|us[ae]|coloq|pint|dej|vay|sac|saqu|quit|cambi)/;

/** true: cada paso sale de sus palabras. Solo eso se hace sin preguntar. */
function isLiteral({ commands, ops }: Done, input: SolveInput): boolean {
  if (commands.length > 0 && judge(commands, checkOf(input)).problems.length > 0) return false;
  if (ops.length === 0) return true;
  const text = plain(input.said);
  // Con un "no" de por medio hay que confirmar qué es lo que sí quiere.
  if (/\b(?:no|tampoco|sino|menos|excepto|salvo)\b/.test(text)) return false;
  const heard = rankMaterials(input.said);
  const top = heard[0]?.score ?? 0;
  const heights = tokenize(input.said).flatMap((token) =>
    token.kind === "quantity" ? readingsMm(token) : [],
  );
  return ops.every((op) => {
    if (op.op !== "finish.clear" && op.op !== "finish.set") return false;
    if (!saidWhere(op.target, text, input)) return false;
    if (op.op === "finish.clear") return /\b(?:sac|saqu|quit|retir)\w*|\bsin\b/.test(text);
    const { up_to_z } = op.finish;
    if (up_to_z === undefined ? /\bhasta\b/.test(text) : !heights.includes(up_to_z)) return false;
    // Con el puntaje más alto y ningún otro igual: es el que nombró.
    const same = heard.filter(({ score }) => score === top);
    return top >= 3 && same.length === 1 && same[0]?.key === op.finish.material;
  });
}

const NAMED: Readonly<Record<string, RegExp>> = {
  floor: /\b(?:pisos?|suelo)\b/,
  walls: /\b(?:muros|paredes)\b/,
  ceiling: /\b(?:cielos?|techo)\b/,
};
/** Nombró esa superficie y está en ese recinto, o la pieza es la que eligió o la única que nombró. */
function saidWhere(target: string, text: string, input: SolveInput): boolean {
  const { piece, slot } = targetParts(target);
  const surface = slot === undefined ? undefined : NAMED[slot];
  if (surface) {
    const spaces = spacesOf(input.doc);
    const name = spaces.find(({ id }) => id === piece)?.name;
    const here = piece === input.space || spaces.length === 1;
    return surface.test(text) && (here || (name !== undefined && text.includes(plain(name))));
  }
  if (input.selected.length === 1 && input.selected[0]?.id === piece) return true;
  const named = mentioned(piecesOf(input.doc), input.said);
  return named.length === 1 && named[0]?.id === piece;
}

/** Ids de la orden que no están en el plano. */
function missing(command: Command, { doc }: SolveInput): string | null {
  const ids = new Set(piecesOf(doc).map((piece) => piece.id));
  const used = JSON.stringify(command).matchAll(
    /"(?:id|with_id|wall_id|wall_a|wall_b|space_id|along)":"([^"]*)"/g,
  );
  for (const [, id = ""] of used) if (!ids.has(id) && !doc.spaces[id]) return id;
  if (command.verb === "distribute") return command.ids.find((id) => !ids.has(id)) ?? null;
  return null;
}

function targetsOf({ doc }: SolveInput): (target: string) => boolean {
  const spaces = new Set(spacesOf(doc).map((space) => space.id));
  const pieces = new Set(
    piecesOf(doc)
      .filter(({ type }) => type !== "space" && type !== "note")
      .map(({ id }) => id),
  );
  return (target) => {
    if (pieces.has(target)) return true;
    const { piece, slot } = targetParts(target);
    if (slot === "floor" || slot === "walls" || slot === "ceiling") return spaces.has(piece);
    return slot !== undefined && doc.walls[piece] !== undefined;
  };
}

const SLOT: Readonly<Record<string, string>> = {
  floor: "el piso",
  walls: "los muros",
  ceiling: "el cielo",
};
function finishText(op: SceneOp, { doc }: SolveInput): string {
  if (op.op !== "finish.set" && op.op !== "finish.clear") return "";
  const { piece, slot } = targetParts(op.target);
  const named = piecesOf(doc).find(({ id }) => id === piece)?.name;
  const room = doc.spaces[piece]?.name;
  const several = Object.keys(doc.spaces).length > 1;
  const where =
    slot !== undefined && SLOT[slot]
      ? `${SLOT[slot]}${room && several ? ` de «${room}»` : ""}`
      : `«${named ?? "la pieza"}»`;
  if (op.op === "finish.clear") return `Sin terminación en ${where}.`;
  const { material, up_to_z } = op.finish;
  const until =
    up_to_z === undefined ? "" : ` hasta ${(up_to_z / 1000).toFixed(2).replace(".", ",")} m`;
  return `${materialOf(material)?.name ?? material} en ${where}${until}.`;
}

/** El texto del botón sale de lo que hace, nunca de lo que escribió la IA. */
function wayOf({ commands, ops }: Done, input: SolveInput): Way {
  const [command] = commands;
  if (command) return { label: labelOf(command, input.doc, input.view), command };
  const label = ops.map((op) => finishText(op, input).replace(/\.$/, "")).join(" y ");
  return { label, ops };
}

const distinct = (ways: readonly Way[]): Way[] => [
  ...new Map(ways.map((way) => [way.label, way])).values(),
];
