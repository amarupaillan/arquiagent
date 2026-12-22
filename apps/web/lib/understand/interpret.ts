import { AiError, type ObjectRequest, type ObjectResponse } from "@arquiagent/ai-adapter";
import type { Command, CommandOption, Hit, PlanDoc, View } from "@arquiagent/plan-contract";

import { problemsOf } from "./check.ts";
import { buildCommandPrompt, buildCommandRetry, COMMAND_SYSTEM, type Example } from "./prompt.ts";
import { plain } from "./quantities.ts";
import {
  type ModelReply,
  ModelReply as ReplySchema,
  REPLY_JSON_SCHEMA,
  toCommand,
} from "./reply.ts";
import type { Resolver, Selected } from "./types.ts";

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
  /** Si está, una orden que no se puede cumplir también cuenta como error a corregir. */
  resolve?: Resolver | null;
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

  const system = [COMMAND_SYSTEM, ...(deps.knowledge ?? [])].join("\n\n");
  const prompt = buildCommandPrompt(input);
  let next = prompt;
  let reason: EscalateReason = "invalid";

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
      // Sin registro de costo no se sigue gastando.
      if (error.code === "COST_LEDGER_FAILED") throw error;
      spent.input_tokens += error.usage?.inputTokens ?? 0;
      spent.output_tokens += error.usage?.outputTokens ?? 0;
      if (error.code !== "BAD_OUTPUT") {
        return finish({ kind: "escalate", reason: "ai_unavailable" });
      }
      reason = "invalid";
      next = buildCommandRetry(prompt, null, ["No cumplía el formato pedido."]);
      continue;
    }

    const read = readReply(output, input, deps.resolve ?? null);
    if (read.ok) return finish(read.value);
    reason = read.reason;
    next = buildCommandRetry(prompt, output, read.problems);
  }
  return finish({ kind: "escalate", reason });
}

type Read =
  { ok: true; value: Interpretation } | { ok: false; reason: EscalateReason; problems: string[] };

function readReply(output: unknown, input: InterpretInput, resolve: Resolver | null): Read {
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
  if (reply.question !== null) {
    return reply.commands.length > 0
      ? invalid(["Pusiste commands y question a la vez: elige uno."])
      : readQuestion(reply.question, input);
  }
  if (reply.commands.length === 0) {
    return invalid(["No pusiste ninguna orden, pregunta ni motivo."]);
  }

  const said = plain(input.said);
  const commands: Command[] = [];
  const problems: string[] = [];
  for (const item of reply.commands) {
    const converted = toCommand(item, said, input.hit);
    if (!converted.ok) {
      problems.push(converted.problem);
      continue;
    }
    commands.push(converted.command);
    problems.push(
      ...problemsOf(converted.command, {
        doc: input.doc,
        view: input.view,
        said: input.asked ? `${input.asked} ${input.said}` : input.said,
        selected: input.selected,
        hitId: input.hit?.entity_id,
        lessons: input.lessons,
      }),
    );
  }
  if (problems.length > 0) return invalid([...new Set(problems)]);
  // La primera se puede comprobar sola; las que siguen dependen de cómo quede el plano.
  const first = commands[0] as Command;
  const outcome = resolve?.(input.doc, first, input.view);
  if (outcome?.kind === "error") return invalid([outcome.message]);
  if (reply.confidence < MIN_CONFIDENCE) {
    return {
      ok: false,
      reason: "low_confidence",
      problems: [
        "Dijiste que no estás seguro. Si hay más de una forma de entenderlo, pregunta; si no, responde lo que entiendes.",
      ],
    };
  }
  return {
    ok: true,
    value:
      commands.length === 1
        ? { kind: "command", command: first, confidence: reply.confidence }
        : { kind: "commands", commands, confidence: reply.confidence },
  };
}

/** Las opciones se tocan sin volver a pasar por la IA: una que no sirve se saca. */
function readQuestion(question: NonNullable<ModelReply["question"]>, input: InterpretInput): Read {
  const said = plain(input.said);
  const pieces = new Set(input.selected.map((item) => item.id));
  const options = question.options.flatMap(({ label, command }): CommandOption[] => {
    const converted = toCommand(command, said, input.hit);
    if (!converted.ok) return [];
    const problems = problemsOf(converted.command, {
      doc: input.doc,
      view: input.view,
      // Una opción propone justo lo que faltaba: su propio texto cuenta como dicho.
      said: `${input.said} ${label}`,
      selected: [
        ...input.selected,
        ...(pieces.has(idOf(converted.command)) ? [] : optionPiece(converted.command, input)),
      ],
      hitId: input.hit?.entity_id,
      lessons: input.lessons,
    });
    return problems.length === 0 ? [{ label, command: converted.command }] : [];
  });
  return {
    ok: true,
    // Con una sola opción no hay nada que elegir: mejor que conteste con sus palabras.
    value: { kind: "question", text: question.text, options: options.length > 1 ? options : [] },
  };
}

const idOf = (command: Command): string => ("id" in command ? command.id : "");

/** "¿Cuál puerta?": cada opción apunta a una pieza que todavía no está seleccionada. */
function optionPiece(command: Command, input: InterpretInput): Selected[] {
  const id = idOf(command);
  if (Object.hasOwn(input.doc.openings, id)) return [{ id, type: "opening" }];
  if (Object.hasOwn(input.doc.equipment, id)) return [{ id, type: "equipment" }];
  if (Object.hasOwn(input.doc.walls, id)) return [{ id, type: "wall" }];
  return [];
}
