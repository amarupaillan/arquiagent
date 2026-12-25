import { AiError, type ObjectRequest, type ObjectResponse } from "@arquiagent/ai-adapter";
import type { Command, CommandOption, Hit, PlanDoc, View } from "@arquiagent/plan-contract";

import type { NewPiece, Said } from "../library/add.ts";
import { DailyLimitError } from "../costs/shared.ts";
import { checkAdds } from "./adding.ts";
import { type CheckInput, fitsAsOption, judge } from "./check.ts";
import { draftOf } from "./draft.ts";
import { generalFor, withGuides } from "./guides.ts";
import { labelOf } from "./labels.ts";
import { buildCommandPrompt, buildCommandRetry, COMMAND_SYSTEM, type Example } from "./prompt.ts";
import { plain } from "./quantities.ts";
import {
  type ModelReply,
  ModelReply as ReplySchema,
  REPLY_JSON_SCHEMA,
  toCommand,
} from "./reply.ts";
import type { Selected } from "./types.ts";

export interface InterpretInput {
  said: string;
  selected: readonly Selected[];
  doc: PlanDoc;
  view: View;
  hit?: Hit | undefined;
  similar: readonly Example[];
  lessons: readonly string[];
  /** Pregunta que se le había hecho, si esta frase la responde. */
  asked?: string | undefined;
}

export interface InterpretDeps {
  ai: { generateObject(request: ObjectRequest): Promise<ObjectResponse> };
  model: string;
  /** Textos de `knowledge/` que tocan a este pedido. */
  knowledge?: readonly string[];
  /** Pone piezas nuevas en el plano. Sin esto, agregar es del lector grande. */
  add?: ((pieces: readonly NewPiece[]) => Promise<Said | null>) | undefined;
  clock?: () => number;
}

/** Por qué pasa al lector grande. */
export type EscalateReason =
  | "beyond" // pide algo que los verbos no hacen
  | "invalid" // dos respuestas que no calzan con el plano o con la frase
  | "low_confidence"
  | "ai_unavailable";

export type Interpretation =
  | { kind: "command"; command: Command; confidence: number }
  | { kind: "commands"; commands: Command[]; confidence: number }
  | { kind: "question"; text: string; options: CommandOption[] }
  /** Se entendió, pero no cabe o no se puede. */
  | { kind: "cannot"; message: string }
  | { kind: "escalate"; reason: EscalateReason };

/** Lo que costó entender, para el registro de correcciones. */
export interface Spent {
  model: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  ms: number;
}

export const MIN_CONFIDENCE = 0.6;
const ATTEMPTS = 2;
const MAX_TOKENS = 1500;

/**
 * Convierte una frase en una orden con el modelo chico. Todo lo que responde se comprueba contra el
 * plano y contra la frase; si algo no calza se le devuelve el error exacto una vez, y si vuelve a
 * fallar, la frase pasa al lector grande. No cambia nada en el plano.
 */
export async function interpretCommand(
  input: InterpretInput,
  deps: InterpretDeps,
): Promise<Interpretation & { spent: Spent }> {
  const clock = deps.clock ?? (() => performance.now());
  const started = clock();
  const spent: Spent = { model: deps.model, calls: 0, input_tokens: 0, output_tokens: 0, ms: 0 };
  const finish = (result: Interpretation): Interpretation & { spent: Spent } => ({
    ...result,
    spent: { ...spent, ms: Math.round(clock() - started) },
  });

  const system = withGuides(generalFor("command", COMMAND_SYSTEM), deps.knowledge ?? []);
  const prompt = buildCommandPrompt(input);
  let next = prompt;
  let reason: EscalateReason = "invalid";
  let bare: Interpretation | null = null;

  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    let output: unknown;
    spent.calls += 1;
    try {
      const response = await deps.ai.generateObject({
        model: deps.model,
        system,
        prompt: next,
        schema: REPLY_JSON_SCHEMA,
        toolName: "correct_plan",
        maxTokens: MAX_TOKENS,
        effort: "low",
      });
      spent.model = response.model;
      spent.input_tokens += response.usage.inputTokens;
      spent.output_tokens += response.usage.outputTokens;
      output = response.output;
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      // Sin registro de costo no se sigue gastando, y con el tope del día usado, tampoco.
      if (error.code === "COST_LEDGER_FAILED" || error instanceof DailyLimitError) throw error;
      spent.input_tokens += error.usage?.inputTokens ?? 0;
      spent.output_tokens += error.usage?.outputTokens ?? 0;
      if (error.code !== "BAD_OUTPUT") {
        return finish({ kind: "escalate", reason: "ai_unavailable" });
      }
      reason = "invalid";
      next = buildCommandRetry(prompt, null, ["No cumplía el formato pedido."]);
      continue;
    }

    const read = await readReply(output, input, deps.add);
    if (read.ok) return finish(read.value);
    reason = read.reason;
    bare = read.bare ?? bare;
    next = buildCommandRetry(prompt, output, read.problems);
  }
  return finish(bare ?? { kind: "escalate", reason });
}

type Read =
  | { ok: true; value: Interpretation }
  | {
      ok: false;
      reason: EscalateReason;
      problems: string[];
      /** Pregunta sin nada que tocar: sirve solo si al reintentar no sale algo mejor. */
      bare?: Interpretation;
    };

async function readReply(
  output: unknown,
  input: InterpretInput,
  add: InterpretDeps["add"],
): Promise<Read> {
  const invalid = (problems: string[]): Read => ({ ok: false, reason: "invalid", problems });
  const parsed = ReplySchema.safeParse(output);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return invalid([`${issue?.path.join(".") ?? ""}: ${issue?.message ?? "forma inválida"}`]);
  }
  const reply = parsed.data;
  if (reply.beyond !== null) {
    return { ok: true, value: { kind: "escalate", reason: "beyond" } };
  }
  if (reply.add && reply.add.length > 0) {
    if (reply.commands.length > 0 || reply.question !== null) {
      // Agregar y además cambiar otra cosa: el lector grande lo hace de una vez.
      return { ok: true, value: { kind: "escalate", reason: "beyond" } };
    }
    if (!add) return { ok: true, value: { kind: "escalate", reason: "beyond" } };
    const checked = checkAdds(reply.add, input);
    if (!checked.ok) return invalid(checked.problems);
    if (reply.confidence < MIN_CONFIDENCE) return unsure();
    const answer = await add(checked.pieces);
    if (answer === null) return { ok: true, value: { kind: "escalate", reason: "beyond" } };
    if (answer.kind !== "commands") return { ok: true, value: answer };
    return {
      ok: true,
      value: { kind: "commands", commands: answer.commands, confidence: reply.confidence },
    };
  }
  if (reply.question !== null) {
    return reply.commands.length > 0
      ? invalid(["Pusiste commands y question a la vez: elige uno."])
      : readQuestion(reply.question, reply.confidence, input);
  }
  if (reply.commands.length === 0) {
    return invalid(["No pusiste ninguna orden, pregunta ni motivo."]);
  }

  const said = plain(input.said);
  const commands: Command[] = [];
  const wrongShape: string[] = [];
  const turns = reply.commands.some((item) => item.verb === "rotate");
  for (const item of reply.commands) {
    const converted = toCommand(item, said, input.hit, turns);
    if (converted.ok) commands.push(converted.command);
    else wrongShape.push(converted.problem);
  }
  if (wrongShape.length > 0) return invalid([...new Set(wrongShape)]);
  const { problems, ask } = judge(commands, checkInput(input));
  if (ask) return { ok: true, value: questionOf(ask.text, ask.commands, input) };
  if (problems.length > 0) return invalid(problems);
  if (reply.confidence < MIN_CONFIDENCE) return unsure();
  return {
    ok: true,
    value:
      commands.length === 1
        ? { kind: "command", command: commands[0] as Command, confidence: reply.confidence }
        : { kind: "commands", commands, confidence: reply.confidence },
  };
}

const unsure = (): Read => ({
  ok: false,
  reason: "low_confidence",
  problems: [
    "Dijiste que no estás seguro. Si hay más de una forma de entenderlo, pregunta; si no, responde lo que entiendes.",
  ],
});

const checkInput = (input: InterpretInput): CheckInput => ({
  doc: input.doc,
  view: input.view,
  said: input.said,
  asked: input.asked,
  selected: input.selected,
  hitId: input.hit?.entity_id,
  lessons: input.lessons,
});

/**
 * Las opciones se tocan sin volver a pasar por la IA: una que no sirve se saca, y el texto de cada
 * una se arma desde su orden, nunca desde lo que escribió el modelo.
 */
function readQuestion(
  question: NonNullable<ModelReply["question"]>,
  confidence: number,
  input: InterpretInput,
): Read {
  const said = plain(input.said);
  const commands = question.options.flatMap(({ command }): Command[] => {
    const converted = toCommand(command, said, input.hit);
    return converted.ok && fitsAsOption(converted.command, checkInput(input))
      ? [converted.command]
      : [];
  });
  // Si lo que dijo ya decide entre las opciones, no había nada que preguntar.
  const decided = commands.filter(
    (command) => judge([command], checkInput(input)).problems.length === 0,
  );
  const [only, another] = distinct(decided, input);
  if (only && !another) return { ok: true, value: { kind: "command", command: only, confidence } };
  const value = questionOf(question.text, commands, input);
  if (value.options.length > 0) return { ok: true, value };
  const draft = draftOf(checkInput(input));
  if (draft?.kind === "ask") {
    return { ok: true, value: questionOf(draft.text, draft.commands, input) };
  }
  return {
    ok: false,
    reason: "invalid",
    problems: [
      "Preguntaste sin opciones para tocar. Pon de 2 a 4, cada una con su orden completa. Si no falta nada por saber, da la orden.",
    ],
    bare: value,
  };
}

/** Dos órdenes que se leen igual son la misma opción. */
const distinct = (commands: readonly Command[], { doc, view }: InterpretInput): Command[] => [
  ...new Map(commands.map((command) => [labelOf(command, doc, view), command])).values(),
];

function questionOf(
  text: string,
  commands: readonly Command[],
  input: InterpretInput,
): Extract<Interpretation, { kind: "question" }> {
  const options = distinct(commands, input).map((command) => ({
    label: labelOf(command, input.doc, input.view),
    command,
  }));
  // Con una sola opción no hay nada que elegir: mejor que conteste con sus palabras.
  return { kind: "question", text, options: options.length > 1 ? options : [] };
}
