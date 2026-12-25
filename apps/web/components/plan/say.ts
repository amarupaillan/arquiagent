import type { Command } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";

import { metres } from "./format";
import { LAMP_NAMES } from "./lamps";
import { describePiece, STATE_NAMES } from "./pieces";

const MEASURES = {
  width: "el ancho",
  depth: "el fondo",
  height: "el alto",
  thickness: "el espesor",
  length: "el largo",
  drop: "cuánto baja",
  sill: "la altura del piso al vano",
  head: "la altura hasta arriba",
} as const;

const PARTS = {
  legs: "las patas",
  shelf: "la repisa de abajo",
  splashback: "el respaldo",
} as const;

/** Lo que la persona hizo con un botón, como queda en la conversación. */
export function saidFor(command: Command, doc: Doc): string {
  const name = (id: string): string => describePiece(doc, id)?.name ?? "Pieza";
  switch (command.verb) {
    case "move_by":
    case "move_to":
    case "snap_to":
    case "align":
      return `Mover: ${name(command.id)}`;
    case "rotate":
      return `Girar: ${name(command.id)}`;
    case "resize":
      return `${name(command.id)}: cambiar ${MEASURES[command.dimension]} a ${metres(command.mm)} m`;
    case "delete":
      return `Borrar: ${name(command.id)}`;
    case "set_state":
      return `${name(command.id)}: ${STATE_NAMES[command.state].toLowerCase()}`;
    case "set_part":
      return `${name(command.id)}: ${command.on ? "poner" : "sacar"} ${PARTS[command.part]}`;
    case "set_component":
      return `${name(command.id)}: cambiar cómo está hecha`;
    case "replace":
      return `Cambiar ${name(command.id)} por ${command.label}`;
    case "set_ceiling":
      return `Cielo a ${metres(command.h)} m`;
    case "add_wall":
      return "Agregar un muro";
    case "raw":
      return (
        furnitureSaid(command.ops, doc) ?? lightsSaid(command.ops, doc) ?? drawn(command.ops[0])
      );
    default:
      return "Cambio en el plano";
  }
}

/** Lo dudoso, confirmado como mueble. */
export const isFurniture = (id: string): Command => ({
  verb: "raw",
  ops: [{ op: "fact.set", key: `${id}.label`, fact: { source: "typed", sure: "verified" } }],
});
/** Queda sin nombre y por confirmar: "Silla" era lo que se creía. */
export const isEquipment = (id: string): Command => ({
  verb: "raw",
  ops: [
    { op: "equipment.set", id, patch: { group: null, label: "Equipo" } },
    { op: "fact.set", key: `${id}.label`, fact: { source: "typed", sure: "assumed" } },
  ],
});

/** Se dijo si algo es mueble o equipo. null: es de otra cosa. */
function furnitureSaid(ops: Extract<Command, { verb: "raw" }>["ops"], doc: Doc): string | null {
  const [op] = ops;
  if (op?.op === "equipment.set" && op.patch.group === null) {
    return `Es un equipo: ${describePiece(doc, op.id)?.name ?? "Pieza"}`;
  }
  if (op?.op !== "fact.set" || !op.key.endsWith(".label")) return null;
  return `Es un mueble: ${describePiece(doc, op.key.slice(0, -".label".length))?.name ?? "Pieza"}`;
}

/** Un cambio de luces. null: es de otra cosa. */
function lightsSaid(ops: Extract<Command, { verb: "raw" }>["ops"], doc: Doc): string | null {
  const [op] = ops;
  if (op?.op === "light.add") {
    return ops.length > 1 ? `Poner ${ops.length} luces` : `Poner: ${LAMP_NAMES[op.kind]}`;
  }
  if (ops.length > 1 && op?.op === "light.set" && op.patch.kelvin) {
    return `${ops.length} luces: ${op.patch.kelvin} K`;
  }
  if (op?.op !== "light.set" && op?.op !== "light.delete") return null;
  const light = doc.lights?.[op.id];
  const name = light ? LAMP_NAMES[light.kind] : "Luz";
  if (op.op === "light.delete") return `Sacar: ${name}`;
  const { kind, kelvin, off, position } = op.patch;
  if (kind) return `Cambiar ${name} por ${LAMP_NAMES[kind]}`;
  if (kelvin) return `${name}: luz de ${kelvin} K`;
  if (off !== undefined) return `${name}: ${off ? "apagar" : "prender"}`;
  return position ? `Mover: ${name}` : `Cambiar: ${name}`;
}

/** Lo que llega ya con sus medidas: algo dibujado con el lápiz. */
function drawn(op: Extract<Command, { verb: "raw" }>["ops"][number] | undefined): string {
  switch (op?.op) {
    case "wall.add":
      return "Muro dibujado con el lápiz";
    case "opening.add":
      return "Vano dibujado con el lápiz";
    case "equipment.place":
      return `Poner: ${op.label}`;
    case "ceiling.add":
    case "ceiling.set":
      return "Cambiar la forma del cielo";
    default:
      return "Cambio dibujado con el lápiz";
  }
}

/** La primera frase de un texto, para una lista. */
export function firstSentence(text: string): string {
  const found = /^[\s\S]*?[.!?…](?=\s|$)/.exec(text.trim());
  return (found?.[0] ?? text).trim();
}
