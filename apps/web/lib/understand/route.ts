import type { Command, CommandOption, Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import type { Op } from "@arquiagent/ops-schema";

import {
  type EscalateReason,
  type InterpretDeps,
  type InterpretInput,
  interpretCommand,
  type Spent,
} from "./interpret.ts";
import { type LengthUnit, tokenize } from "./quantities.ts";
import { quickCommand, type QuickContext } from "./quick.ts";
import type { Applier, Resolver, Selected } from "./types.ts";

export interface UnderstandInput {
  said: string;
  selected: readonly Selected[];
  doc: PlanDoc;
  view: View;
  hit?: Hit | undefined;
  awaiting: QuickContext["awaiting"];
  asked?: string | undefined;
}

export interface UnderstandDeps {
  resolve: Resolver;
  apply: Applier;
  /** null: no hay IA configurada; lo que no se entiende solo pasa al lector grande. */
  ai: Pick<InterpretDeps, "ai" | "model"> | null;
  /** Unidad que él enseñó para los números sin unidad. Solo se pide si la frase trae uno. */
  taught: () => Promise<LengthUnit | null>;
  /** Lo que solo hace falta si se va a llamar a la IA. */
  background: () => Promise<
    Pick<InterpretInput, "similar" | "lessons"> & { knowledge: readonly string[] }
  >;
}

/** Quién entendió la frase: reglas fijas, modelo chico, o el lector grande que ya existe. */
export type Level = "quick" | "interpret" | "escalate";

export type Answer =
  | { level: Level; kind: "ops"; ops: Op[]; said: string; commands: Command[] }
  | { level: Level; kind: "question"; text: string; options: CommandOption[]; commands: Command[] }
  | { level: "quick"; kind: "control"; action: "accept" | "undo" }
  /** Se entendió, pero no se puede hacer. El mensaje es para la persona. */
  | { level: Level; kind: "cannot"; message: string; commands: Command[] }
  | { level: "escalate"; kind: "escalate"; reason: EscalateReason };

export type Understood = Answer & { spent: Spent | null };

/**
 * Entiende una corrección corta con lo más barato que alcance: reglas, modelo chico y, si ninguno
 * puede, "escalate" para que la lea el modelo grande. No guarda ni cambia nada.
 */
export async function understand(
  input: UnderstandInput,
  deps: UnderstandDeps,
): Promise<Understood> {
  const bare = tokenize(input.said).some((token) => token.kind === "quantity" && !token.unit);
  const quick = quickCommand(input.said, { ...input, taught: bare ? await deps.taught() : null });
  if (quick.kind === "control") {
    return { level: "quick", kind: "control", action: quick.action, spent: null };
  }
  if (quick.kind === "command") {
    return { ...carryOut([quick.command], "quick", input, deps), spent: null };
  }
  if (quick.kind === "question") {
    const options = possible(quick.options, input, deps.resolve);
    return { level: "quick", ...quick, options, commands: [], spent: null };
  }
  if (!deps.ai) return { ...escalate("ai_unavailable"), spent: null };

  const { similar, lessons, knowledge } = await deps.background();
  const { spent, ...read } = await interpretCommand(
    {
      said: input.said,
      selected: input.selected,
      doc: input.doc,
      view: input.view,
      hit: input.hit,
      asked: input.asked,
      similar,
      lessons,
    },
    { ...deps.ai, knowledge, resolve: deps.resolve },
  );
  switch (read.kind) {
    case "escalate":
      return { ...escalate(read.reason), spent };
    case "question": {
      const options = possible(read.options, input, deps.resolve);
      return { level: "interpret", ...read, options, commands: [], spent };
    }
    case "command":
      return { ...carryOut([read.command], "interpret", input, deps), spent };
    case "commands":
      return { ...carryOut(read.commands, "interpret", input, deps), spent };
  }
}

const escalate = (reason: EscalateReason): Answer & { level: "escalate" } => ({
  level: "escalate",
  kind: "escalate",
  reason,
});

/** Saca las opciones que no se podrían hacer, mientras queden al menos dos para elegir. */
function possible(
  options: CommandOption[],
  { doc, view }: UnderstandInput,
  resolve: Resolver,
): CommandOption[] {
  const left = options.filter(({ command }) => resolve(doc, command, view).kind !== "error");
  return left.length > 1 ? left : options;
}

/** Calcula las operaciones. Cada orden parte del plano que dejó la anterior: van todas o ninguna. */
export function carryOut(
  commands: Command[],
  level: Level,
  { doc, view }: Pick<UnderstandInput, "doc" | "view">,
  { resolve, apply }: Pick<UnderstandDeps, "resolve" | "apply">,
): Answer {
  const ops: Op[] = [];
  const said: string[] = [];
  let current = doc;
  for (const command of commands) {
    const resolved = resolve(current, command, view);
    if (resolved.kind === "error") {
      return { level, kind: "cannot", message: resolved.message, commands };
    }
    if (resolved.kind === "question") {
      // Responder una parte botaría las otras órdenes de la frase: que la lea entera el grande.
      if (commands.length > 1) return escalate("invalid");
      return {
        level,
        kind: "question",
        text: resolved.text,
        options: resolved.options,
        commands,
      };
    }
    ops.push(...resolved.ops);
    said.push(resolved.said);
    if (commands.length > 1) {
      const next = apply(current, resolved.ops);
      if (!next) return escalate("invalid");
      current = next;
    }
  }
  return { level, kind: "ops", ops, said: said.join(" "), commands };
}
