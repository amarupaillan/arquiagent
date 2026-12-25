import type { Op } from "@arquiagent/ops-schema";
import { isFurnitureName } from "@arquiagent/plan-core";
import { z } from "zod";

import { answered, isMade } from "./answers.ts";
import type { ImportPiece, Reading } from "./contract.ts";

/** Lo que la persona corrigió en la vista previa. Es lo único que el servidor le cree al navegador. */
const id = z.string().min(1).max(64);
const Answer = z.strictObject({
  /** De qué pregunta: ver `questionKey`. */
  question: z.string().min(1).max(100),
  /** `piece`: es de estos equipos. `missing`: es un equipo que falta. `note`: se deja escrito. */
  as: z.enum(["piece", "missing", "note", "nothing"]),
  ids: z.array(id).max(500).default([]),
  name: z.string().trim().min(1).max(120).nullable().default(null),
});
export type Answer = z.infer<typeof Answer>;
export const Changes = z.strictObject({
  removed: z.array(id).max(20_000).default([]),
  names: z
    .array(
      z.strictObject({
        id,
        name: z.string().trim().min(1).max(120),
        /** Lo propuso la IA y nadie lo ha tocado: sigue por revisar. */
        ai: z.boolean().optional(),
        /** Salió del listado de códigos: otro listado lo reemplaza. */
        listed: z.boolean().optional(),
      }),
    )
    .max(20_000)
    .default([]),
  openings: z
    .array(z.strictObject({ id, type: z.enum(["door", "window", "pass"]) }))
    .max(20_000)
    .default([]),
  /** Lo que se leyó como mueble o planta, y la persona dice que es un equipo. */
  equipment: z.array(id).max(20_000).default([]),
  /** Piezas dudosas que la persona miró y dio por buenas. */
  checked: z.array(id).max(20_000).default([]),
  /** Lo que contestó sobre lo escrito que no se pudo unir a una pieza. */
  answers: z.array(Answer).max(2_000).default([]),
  /** Milímetros por unidad que la persona dio por buenos cuando el lector no estaba seguro. */
  scale_ok: z.number().finite().positive().nullable().default(null),
});
export type Changes = z.infer<typeof Changes>;
export type OpeningKind = Changes["openings"][number]["type"];

export const NO_CHANGES: Changes = {
  removed: [],
  names: [],
  openings: [],
  equipment: [],
  checked: [],
  answers: [],
  scale_ok: null,
};

/** ¿Se puede crear con esta escala? El lector está seguro, o la persona confirmó justo esta. */
export const scaleSettled = (scale: Reading["scale"], changes: Changes): boolean =>
  scale !== null && (scale.sure || scale.mm_per_unit === changes.scale_ok);
export const UNNAMED = "Equipo";

const isOpening = (kind: ImportPiece["kind"]): boolean =>
  kind === "door" || kind === "window" || kind === "pass";

/** ¿La persona le puede cambiar el nombre? */
export const isNamed = (kind: ImportPiece["kind"]): boolean =>
  kind === "equipment" || kind === "furniture" || kind === "plant" || kind === "room";

/** Aplica las correcciones sobre lo leído. Lo que ya no existe se salta: una corrección no inventa. */
export function corrected(
  reading: Pick<Reading, "ops" | "pieces" | "questions" | "scale">,
  changes: Changes,
): Pick<Reading, "ops" | "pieces"> {
  // Antes que las respuestas: un código solo se une a un equipo.
  // Escribir "Lavamanos" sobre una silla dudosa dice que es un equipo.
  const renamedTo = changes.names.filter(({ name }) => !isFurnitureName(name)).map(({ id }) => id);
  const equipment = asEquipment(reading, [...changes.equipment, ...renamedTo]);
  const { ops, pieces } = answered(equipment, changes.answers);
  const gone = new Set(changes.removed);
  // Un muro se lleva sus puertas y ventanas.
  for (const op of ops) {
    if (op.op === "opening.add" && op.id !== undefined && gone.has(op.wall_id)) gone.add(op.id);
  }
  const names = new Map(changes.names.map((item) => [item.id, item.name]));
  const types = new Map(changes.openings.map((item) => [item.id, item.type]));
  return {
    ops: ops.flatMap((op) => {
      const kept = without(op, gone);
      return kept === null ? [] : [retyped(renamed(kept, names), types)];
    }),
    pieces: pieces.flatMap((piece) => {
      if (gone.has(piece.id)) return [];
      const type = isOpening(piece.kind) ? types.get(piece.id) : undefined;
      const named = isNamed(piece.kind);
      const name = named ? names.get(piece.id) : undefined;
      return [{ ...piece, ...(type ? { kind: type } : {}), ...(name ? { name } : {}) }];
    }),
  };
}

/** ¿Se leyó como algo que no va en la lista de equipos ni en la cotización? */
export const isGrouped = (kind: ImportPiece["kind"]): boolean =>
  kind === "furniture" || kind === "plant";

/** Pasa a equipo lo que se leyó como mueble. Queda sin nombre: "Silla" era lo que se creía. */
function asEquipment<T extends Pick<Reading, "ops" | "pieces">>(reading: T, ids: string[]): T {
  const chosen = new Set(ids);
  const moved = new Set(
    reading.pieces.flatMap(({ id, kind }) => (chosen.has(id) && isGrouped(kind) ? [id] : [])),
  );
  if (moved.size === 0) return reading;
  return {
    ...reading,
    ops: reading.ops.map((op) => {
      if (op.op !== "equipment.place" || !moved.has(op.id ?? "")) return op;
      const { group: _group, ...rest } = op;
      return { ...rest, label: UNNAMED };
    }),
    pieces: reading.pieces.map((piece) =>
      moved.has(piece.id)
        ? {
            ...piece,
            kind: "equipment",
            name: UNNAMED,
            sure: "assumed",
            why: "falta decir qué equipo es",
          }
        : piece,
    ),
  };
}

const idOf = (op: Op): string | undefined => ("id" in op ? op.id : undefined);

/** La operación sin lo que se quitó. null: era de una pieza quitada, o dependía de ella. */
function without(op: Op, gone: ReadonlySet<string>): Op | null {
  const own = idOf(op);
  if (own !== undefined && gone.has(own)) return null;
  if (op.op === "opening.add") return gone.has(op.wall_id) ? null : op;
  if (op.op === "fact.set") return gone.has(op.key.slice(0, op.key.indexOf("."))) ? null : op;
  if (op.op === "dim.add") {
    const lost = [op.from, op.to].some(
      (ref) =>
        (ref.kind === "wall_end" && gone.has(ref.wall_id)) ||
        (ref.kind === "opening_edge" && gone.has(ref.opening_id)) ||
        (ref.kind === "equipment" && gone.has(ref.equipment_id)),
    );
    return lost ? null : op;
  }
  if (op.op === "equipment.place" && op.attach) {
    const { to } = op.attach;
    const held =
      to.kind === "wall"
        ? [to.wall_id]
        : to.kind === "corner"
          ? [to.wall_a, to.wall_b]
          : [to.equipment_id];
    // Queda donde estaba, sin apoyo.
    if (held.some((other) => gone.has(other))) return { ...op, attach: undefined };
  }
  return op;
}

function renamed(op: Op, names: ReadonlyMap<string, string>): Op {
  const name = names.get(idOf(op) ?? "");
  if (name === undefined) return op;
  if (op.op === "equipment.place") return { ...op, label: name };
  if (op.op === "note.add") return { ...op, text: name };
  return op.op === "space.add" ? { ...op, name } : op;
}

function retyped(op: Op, types: ReadonlyMap<string, OpeningKind>): Op {
  if (op.op !== "opening.add") return op;
  const type = types.get(op.id ?? "");
  if (type === undefined || type === op.type) return op;
  // La hoja y la altura eran de lo que se creía que era.
  const { op: name, id: own, wall_id, offset, width, state } = op;
  return {
    op: name,
    id: own,
    wall_id,
    offset,
    width,
    type,
    ...(state ? { state } : {}),
  };
}

/** Las piezas que la persona todavía no miró: supuestas, y sin una corrección suya. */
export function toReview(pieces: readonly ImportPiece[], changes: Changes): ImportPiece[] {
  // El listado dice qué es, pero no la medida de un equipo que no estaba dibujado.
  const settled = changes.names.filter((item) => !item.ai && !(item.listed && isMade(item.id)));
  const seen = new Set([
    ...changes.checked,
    ...[...settled, ...changes.openings].map((item) => item.id),
  ]);
  // Un nombre no confirma que sea un mueble: eso lo saca de la cotización, y se dice a propósito.
  const confirmed = new Set(changes.checked);
  return pieces.filter(
    ({ id: own, kind, sure }) =>
      sure === "assumed" && !(isGrouped(kind) ? confirmed : seen).has(own),
  );
}

/** Operaciones que dejan marcado en el plano (con ≈) lo que sigue por revisar. */
export function doubtOps(ops: readonly Op[], doubts: readonly ImportPiece[]): Op[] {
  const known = new Set(ops.flatMap((op) => (op.op === "fact.set" ? [op.key] : [])));
  return doubts.flatMap((piece): Op[] => {
    const field =
      isNamed(piece.kind) && piece.kind !== "room"
        ? "label"
        : isOpening(piece.kind)
          ? "type"
          : null;
    const key = `${piece.id}.${field}`;
    if (field === null || known.has(key) || !/^[^.\s]+$/.test(piece.id)) return [];
    return [{ op: "fact.set", key, fact: { source: "import", sure: "assumed" } }];
  });
}
