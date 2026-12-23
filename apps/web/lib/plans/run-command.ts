import type { Command, CommandOption, Resolved, View } from "@arquiagent/plan-contract";
import type { Op } from "@arquiagent/ops-schema";
import { apply, classifyEquipment, type Doc } from "@arquiagent/plan-core";

import { doorName } from "./door-name.ts";

/** `resolveCommand` de plan-core. Se inyecta para poder probar sin él. */
export type Resolver = (doc: Doc, command: Command, view: View) => Resolved;

/** El plano en pantalla, sin girar. */
export const PLAN_VIEW: View = { kind: "plan", rotation_deg: 0 };

export type Ran =
  | { kind: "ops"; ops: Op[]; doc: Doc; said: string }
  | { kind: "question"; text: string; options: CommandOption[] }
  | { kind: "error"; message: string };

const CANNOT = "Eso todavía no lo sé hacer. Escríbalo en la conversación y lo veo.";

/**
 * Calcula cómo queda el plano con una o más órdenes, cada una sobre lo que dejó la anterior. Lo usan
 * igual la pantalla (para mostrarlo al tiro) y el servidor (que no confía en la pantalla). No cambia
 * `doc` y nunca lanza.
 */
export function runCommands(
  doc: Doc,
  commands: readonly Command[],
  view: View,
  resolve: Resolver,
): Ran {
  const ops: Op[] = [];
  const said: string[] = [];
  let current = doc;
  for (const command of commands) {
    let resolved: Resolved;
    try {
      resolved = resolve(current, command, view);
    } catch (error) {
      const name = error instanceof Error ? error.name : "desconocido";
      console.error(JSON.stringify({ event: "resolve_failed", verb: command.verb, name }));
      return { kind: "error", message: CANNOT };
    }
    if (resolved.kind !== "ops") return resolved;
    const applied = apply(current, resolved.ops);
    if (!applied.ok) return { kind: "error", message: applied.error.message };
    current = applied.value;
    ops.push(...resolved.ops);
    said.push(drawnText(command) ?? resolved.said);
  }
  return { kind: "ops", ops, doc: current, said: said.join(" ") };
}

/** Lo dibujado con el lápiz llega ya con sus medidas: se dice qué se agregó. */
function drawnText(command: Command): string | null {
  if (command.verb !== "raw") return null;
  // De dónde salió cada dato va junto con la pieza y no es un cambio aparte.
  const changes = command.ops.filter((item) => item.op !== "fact.set");
  const placed = changes.filter((item) => item.op === "equipment.place");
  if (placed.length > 0 && placed.length === changes.length) {
    return `Agregué: ${listed(placed.map((item) => placedText(item, command.ops)))}.`;
  }
  const [op, ...others] = changes;
  if (others.length > 0) return null;
  if (op?.op === "opening.add" && op.type === "door" && facts(command.ops, op.id)) {
    const width = `${metres(op.width)} m${assumed(command.ops, `${op.id}.width`) ? " de ancho supuesto" : ""}`;
    return `Agregué una ${doorName(op.leaf)} de ${width}.`;
  }
  // Con otro cambio más, decir solo este sería contar la mitad.
  const only = (patch: object): boolean =>
    Object.keys(patch).every((key) => key === "leaf" || key === "hinge");
  if (op?.op === "opening.set" && op.patch.leaf !== undefined && only(op.patch)) {
    return `Ahora es una ${doorName(op.patch.leaf ?? undefined)}.`;
  }
  switch (op?.op) {
    case "wall.add":
      return "Agregué el muro.";
    case "opening.add":
      return "Agregué el vano.";
    default:
      return null;
  }
}

/** Solo una puerta pedida hablando trae anotado de dónde salió su ancho. */
const facts = (ops: readonly Op[], id: string | undefined): boolean =>
  ops.some((item) => item.op === "fact.set" && item.key === `${id}.width`);
const assumed = (ops: readonly Op[], key: string): boolean =>
  ops.some((item) => item.op === "fact.set" && item.key === key && item.fact?.sure === "assumed");

type Placed = Extract<Op, { op: "equipment.place" }>;

/** "mesón (1,50 × 0,70 m, medidas supuestas)": lo que no se sabe de verdad se dice. */
function placedText(place: Placed, ops: readonly Op[]): string {
  const { id, label, footprint } = place;
  const guessed = assumed(ops, `${id}.footprint`);
  const boxed = !place.catalog_id && footprint && classifyEquipment(place) === "unknown";
  const notes = [
    footprint ? `${metres(footprint.w)} × ${metres(footprint.d)} m` : null,
    guessed ? "medidas supuestas" : null,
    boxed ? "dibujado como una caja" : null,
  ].filter((note) => note !== null);
  const name = label.charAt(0).toLowerCase() + label.slice(1);
  return notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
}
const metres = (mm: number): string => (mm / 1000).toFixed(2).replace(".", ",");
const listed = (items: readonly string[]): string =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} y ${items.at(-1)}` : (items[0] ?? "");

type Nudge = Extract<Command, { verb: "move_by" | "move_to" | "rotate" | "resize" }>;

/**
 * Ajustes que se repiten sobre lo mismo hasta que queda bien: correr de a poco, arrastrar, girar o
 * volver a escribir la misma medida.
 */
const isNudge = (command: Command): command is Nudge =>
  command.verb === "move_by" ||
  command.verb === "move_to" ||
  command.verb === "rotate" ||
  command.verb === "resize";

const sameKind = (a: Nudge, b: Nudge): boolean =>
  a.id === b.id &&
  a.verb === b.verb &&
  (a.verb !== "resize" || b.verb !== "resize" || a.dimension === b.dimension);

/** true si la orden sigue ajustando lo que las anteriores ya ajustaban. */
export function continues(earlier: readonly Command[], command: Command): boolean {
  return (
    earlier.length > 0 &&
    isNudge(command) &&
    earlier.every((item) => isNudge(item) && sameKind(item, command))
  );
}

const OPPOSITE = { left: "right", right: "left", up: "down", down: "up" } as const;
const sideways = (direction: keyof typeof OPPOSITE): boolean =>
  direction === "left" || direction === "right";

/**
 * Junta ajustes seguidos de la misma pieza en el menor número de órdenes: diez toques de 1 cm son una
 * orden de 10 cm, ir y volver no es ninguna, y de varios arrastres vale el último.
 */
export function coalesce(commands: readonly Command[]): Command[] {
  const out: Command[] = [];
  for (const command of commands) {
    if (!isNudge(command)) {
      out.push(command);
      continue;
    }
    let at = out.length - 1;
    for (; at >= 0; at -= 1) {
      const earlier = out[at] as Command;
      if (!isNudge(earlier) || !sameKind(earlier, command)) {
        at = -1;
        break;
      }
      if (mergeable(earlier, command)) break;
    }
    if (at < 0) {
      if (!isNothing(command)) out.push(command);
      continue;
    }
    const merged = merge(out[at] as Nudge, command);
    if (isNothing(merged)) out.splice(at, 1);
    else out[at] = merged;
  }
  return out;
}

const mergeable = (a: Nudge, b: Nudge): boolean =>
  a.verb !== "move_by" || b.verb !== "move_by" || sideways(a.direction) === sideways(b.direction);

const isNothing = (command: Nudge): boolean =>
  (command.verb === "move_by" && command.mm === 0) ||
  (command.verb === "rotate" && command.by_deg === 0);

function merge(a: Nudge, b: Nudge): Nudge {
  if (a.verb === "move_by" && b.verb === "move_by") {
    const mm = a.mm + (a.direction === b.direction ? b.mm : -b.mm);
    return mm < 0 ? { ...a, direction: OPPOSITE[a.direction], mm: -mm } : { ...a, mm };
  }
  if (a.verb === "rotate" && b.verb === "rotate") {
    const turn = (((a.by_deg + b.by_deg) % 360) + 360) % 360;
    return { ...a, by_deg: turn > 180 ? turn - 360 : turn };
  }
  return b;
}
