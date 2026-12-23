import type { Command, CommandOption, Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import type { Op } from "@arquiagent/ops-schema";

import { type ComponentDeps, type Drawing, interpretComponent } from "./component.ts";
import { componentTalk, type Talk, type Turn } from "./component-talk.ts";
import { onFloor } from "./floor.ts";
import { draftOf } from "./draft.ts";
import {
  type EscalateReason,
  type InterpretDeps,
  type InterpretInput,
  interpretCommand,
  type Spent,
} from "./interpret.ts";
import { labelOf } from "./labels.ts";
import { newWall } from "./new-wall.ts";
import { readLevels } from "./levels.ts";
import { readServices } from "./services.ts";
import { readParts } from "./parts.ts";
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
  /** El plano sin la propuesta que falta aceptar. */
  base?: PlanDoc | undefined;
  /** Lo último que se conversó. */
  recent?: readonly Turn[] | undefined;
}

export interface UnderstandDeps {
  resolve: Resolver;
  apply: Applier;
  /** Pone piezas nuevas en el plano, con lo que hay en la librería. */
  add?: InterpretDeps["add"];
  /** null: no hay IA configurada; lo que no se entiende solo pasa al lector grande. */
  ai: Pick<InterpretDeps, "ai" | "model"> | null;
  /** Cómo se dibuja cada pieza. Sin esto no se cambian piezas por dentro. */
  drawing?: Drawing | undefined;
  /** Con quién se reintenta un cambio de pieza que no sirvió. */
  second?: string | undefined;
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
  | { level: Level; kind: "cannot"; message: string; commands: Command[]; final?: true }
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
  const taught = bare ? await deps.taught() : null;
  /** Lo que tocó en la maqueta viene con la vista. */
  const hit = input.hit ?? (input.view.kind === "scene" ? input.view.hit : undefined);
  // Antes que lo demás: "ese sector está 15 más arriba" habla del piso, no de correr lo elegido.
  const works = input.asked
    ? null
    : (readServices({ ...input, hit, taught }) ?? readLevels({ ...input, hit, taught }));
  if (works?.kind === "clear") {
    return { ...carryOut(works.commands, "quick", input, deps), spent: null };
  }
  if (works?.kind === "ask") {
    return { ...asks(works.text, works.commands, input, deps.resolve), spent: null };
  }
  const quick = quickCommand(input.said, { ...input, taught });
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
  const parts = input.asked ? null : readParts(input);
  if (parts?.kind === "clear") {
    return { ...carryOut(parts.commands, "quick", input, deps), spent: null };
  }
  if (parts?.kind === "ask") {
    return { ...asks(parts.text, parts.commands, input, deps.resolve), spent: null };
  }
  const talk = componentTalk({
    said: input.said,
    doc: input.doc,
    selected: [
      ...input.selected.map((item) => item.id),
      ...[touchedPiece(input)].filter((id) => id !== undefined),
    ],
    recent: input.recent,
  });
  if (talk?.which && deps.ai && deps.drawing) {
    const message =
      "Hay más de un muro. Toque el que quiere cambiar y dígamelo de nuevo. Para pintarlos todos, dígalo en la maqueta.";
    return { level: "quick", kind: "cannot", message, final: true, commands: [], spent: null };
  }
  const inside = talk ? await changePiece(input, deps, talk) : null;
  if (inside && inside.kind !== "other") return inside.answer;
  /** Lo que ya se gastó leyendo la frase como un cambio de pieza. */
  const earlier = inside?.spent ?? null;
  const wall = input.asked ? null : newWall({ ...input, hit, taught });
  if (wall?.kind === "clear") {
    return { ...carryOut([wall.command], "quick", input, deps), spent: null };
  }
  // Sin IA, preguntar por dónde va es mejor que pasárselo a quien solo lee croquis.
  if (wall?.kind === "ask" && (wall.sure || !deps.ai)) {
    return { ...asks(wall.text, wall.commands, input, deps.resolve), spent: null };
  }
  const draft = wall
    ? null
    : draftOf({ ...input, hitId: touchedPiece(input), lessons: [], taught });
  if (draft?.kind === "clear") {
    return { ...carryOut(draft.commands, "quick", input, deps), spent: null };
  }
  if (draft?.kind === "ask" && draft.sure) {
    return { ...asks(draft.text, draft.commands, input, deps.resolve), spent: null };
  }
  if (!deps.ai) return { ...escalate("ai_unavailable"), spent: null };

  const { similar, lessons, knowledge } = await deps.background();
  const { spent: used, ...read } = await interpretCommand(
    {
      said: input.said,
      selected: input.selected,
      doc: input.doc,
      view: input.view,
      hit: input.hit ?? marked(hit, input.selected),
      asked: input.asked,
      similar,
      lessons,
    },
    { ...deps.ai, knowledge, add: deps.add },
  );
  const spent = added(used, earlier);
  switch (read.kind) {
    case "escalate": {
      // Una pieza elegida y algo que los verbos no hacen: puede ser un cambio de cómo está hecha.
      const ids = input.selected
        .filter(({ type }) => type === "equipment" || type === "opening")
        .map(({ id }) => id);
      if (read.reason === "beyond" && !inside && ids.length > 0) {
        const last = await changePiece(input, deps, { ids, told: true });
        if (last && last.kind !== "other") {
          return { ...last.answer, spent: added(spent, last.answer.spent) };
        }
      }
      return { ...escalate(read.reason), spent };
    }
    case "question": {
      const options = possible(read.options, input, deps.resolve);
      return { level: "interpret", ...read, options, commands: [], spent };
    }
    case "cannot":
      return { level: "interpret", ...read, commands: [], spent };
    case "command":
      return { ...carryOut([read.command], "interpret", input, deps), spent };
    case "commands":
      return { ...carryOut(read.commands, "interpret", input, deps), spent };
  }
}

type Inside =
  { kind: "answer"; answer: Understood; spent: Spent } | { kind: "other"; spent: Spent };

/** Un cambio de cómo está hecha la pieza. null: no hay con qué leerlo. */
async function changePiece(
  input: UnderstandInput,
  deps: UnderstandDeps,
  talk: Talk,
): Promise<Inside | null> {
  if (!deps.ai || !deps.drawing) return null;
  const { doc, view } = input;
  const { lessons } = await deps.background();
  const preview: ComponentDeps["preview"] = (command) => {
    const resolved = deps.resolve(unlocked(doc, command.id), command, view);
    if (resolved.kind === "ops") return deps.apply(unlocked(doc, command.id), resolved.ops);
    // Falta un detalle ("¿en qué se afirma?"): se pregunta después, no es que no se pueda.
    return resolved.kind === "question" ? doc : null;
  };
  const { spent, ...read } = await interpretComponent(
    { ...input, talk, lessons },
    { ...deps.ai, second: deps.second, drawing: deps.drawing, preview },
  );
  if (read.kind === "other") return { kind: "other", spent };
  const answer: Answer =
    read.kind === "command"
      ? carryOut([read.command], "interpret", input, deps)
      : { level: "interpret", ...read, commands: [] };
  return { kind: "answer", answer: { ...answer, spent }, spent };
}

/** Un producto de marca no se modifica, pero lo pedido se prueba igual: va en la copia que se ofrece. */
export function unlocked(doc: PlanDoc, id: string): PlanDoc {
  const piece = doc.equipment[id];
  if (!piece?.catalog_id) return doc;
  const { catalog_id: _brand, ...copy } = piece;
  return { ...doc, equipment: { ...doc.equipment, [id]: copy } };
}

/** Lo gastado en dos lecturas de la misma frase. */
const added = (last: Spent, other: Spent | null): Spent =>
  other === null
    ? last
    : {
        model: last.model,
        calls: last.calls + other.calls,
        input_tokens: last.input_tokens + other.input_tokens,
        output_tokens: last.output_tokens + other.output_tokens,
        ms: last.ms + other.ms,
      };

/** El piso no es una pieza: tocarlo dice dónde, no cuál. */
const touchedPiece = ({ hit, doc }: UnderstandInput): string | undefined =>
  hit && !onFloor(doc, hit) ? hit.entity_id : undefined;

/** Una pieza elegida ya es "esto". Lo demás que tocó (el piso, un muro) es "acá". */
const marked = (hit: Hit | undefined, selected: readonly Selected[]): Hit | undefined =>
  hit && !selected.some((item) => item.id === hit.entity_id) ? hit : undefined;

const escalate = (reason: EscalateReason): Answer & { level: "escalate" } => ({
  level: "escalate",
  kind: "escalate",
  reason,
});

/** Pregunta con una opción por cada orden posible. */
const asks = (
  text: string,
  commands: readonly Command[],
  input: UnderstandInput,
  resolve: Resolver,
): Answer => ({
  level: "quick",
  kind: "question",
  text,
  options: possible(
    commands.map((command) => ({ label: labelOf(command, input.doc, input.view), command })),
    input,
    resolve,
  ),
  commands: [],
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
