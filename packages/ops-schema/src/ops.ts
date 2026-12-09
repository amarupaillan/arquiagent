import { z } from "zod";

import { Equipment, Dimension, Note, Opening, Soffit, Wall } from "./entities.ts";
import { LIMITS } from "./limits.ts";
import {
  boundedMm,
  DimensionAnchor,
  Id,
  OpeningType,
  Pt,
  Ref,
  Rotation,
  Size,
  Swing,
  Vec,
  WallKind,
} from "./primitives.ts";

/** Parche no vacío de un muro: nunca cambia `id`. */
const nonEmpty = <T extends z.ZodType>(schema: T) =>
  schema.refine(
    (patch) => Object.keys(patch as object).length > 0,
    "el parche no puede estar vacío",
  );

export const WallPatch = nonEmpty(Wall.omit({ id: true }).partial().strict());
export const OpeningPatch = nonEmpty(Opening.omit({ id: true }).partial().strict());

const wallThickness = boundedMm(LIMITS.wallThicknessMm.min, LIMITS.wallThicknessMm.max);

// ---------- Muros ----------

export const WallAddOp = z.strictObject({
  op: z.literal("wall.add"),
  id: Id.optional(),
  a: Pt,
  b: Pt,
  thickness: wallThickness,
  kind: WallKind.optional(),
});

export const WallDeleteOp = z.strictObject({ op: z.literal("wall.delete"), id: Id });
export const WallMarkDemolishOp = z.strictObject({ op: z.literal("wall.mark_demolish"), id: Id });
export const WallMoveOp = z.strictObject({ op: z.literal("wall.move"), id: Id, delta: Vec });
export const WallSetOp = z.strictObject({
  op: z.literal("wall.set"),
  id: Id,
  patch: WallPatch,
});

// ---------- Vanos ----------

export const OpeningAddOp = z.strictObject({
  op: z.literal("opening.add"),
  id: Id.optional(),
  wall_id: Id,
  offset: boundedMm(0, LIMITS.coordAbsMm),
  width: boundedMm(LIMITS.openingWidthMm.min, LIMITS.openingWidthMm.max),
  type: OpeningType,
  swing: Swing.optional(),
});

export const OpeningSetOp = z.strictObject({
  op: z.literal("opening.set"),
  id: Id,
  patch: OpeningPatch,
});

export const OpeningDeleteOp = z.strictObject({ op: z.literal("opening.delete"), id: Id });

// ---------- Cenefas ----------

export const SoffitAddOp = z.strictObject({
  op: z.literal("soffit.add"),
  id: Id.optional(),
  polygon: Soffit.shape.polygon,
  drop: Soffit.shape.drop,
  depth: Soffit.shape.depth,
});

export const SoffitDeleteOp = z.strictObject({ op: z.literal("soffit.delete"), id: Id });

// ---------- Equipos ----------

export const EquipmentPlaceOp = z.strictObject({
  op: z.literal("equipment.place"),
  id: Id.optional(),
  label: Equipment.shape.label,
  catalog_id: Id.optional(),
  position: Pt,
  rotation: Rotation,
  footprint: Size.optional(),
});

export const EquipmentMoveOp = z.strictObject({
  op: z.literal("equipment.move"),
  id: Id,
  position: Pt,
  rotation: Rotation.optional(),
});

export const EquipmentRemoveOp = z.strictObject({ op: z.literal("equipment.remove"), id: Id });

// ---------- Cotas ----------

export const DimAddOp = z.strictObject({
  op: z.literal("dim.add"),
  id: Id.optional(),
  from: Ref,
  to: Ref,
  offset: Dimension.shape.offset.optional(),
  value_override: Dimension.shape.value_override,
});

export const DimSetOp = z.strictObject({
  op: z.literal("dim.set"),
  id: Id,
  value: boundedMm(LIMITS.dimensionValueMm.min, LIMITS.dimensionValueMm.max),
  anchor: DimensionAnchor,
});

export const DimDeleteOp = z.strictObject({ op: z.literal("dim.delete"), id: Id });

// ---------- Notas ----------

export const NoteAddOp = z.strictObject({
  op: z.literal("note.add"),
  id: Id.optional(),
  position: Pt,
  text: Note.shape.text,
  stroke_ids: Note.shape.stroke_ids.optional(),
});

export const NoteDeleteOp = z.strictObject({ op: z.literal("note.delete"), id: Id });

// ---------- Contador de ids (uso interno de invert) ----------

/**
 * Fija el contador de ids de un prefijo al valor dado (0 = sin contador).
 * Lo emite solo `invert` para deshacer el avance del contador al crear entidades
 * sin `id`. Fuera de A3: ver packages/ops-schema/README.md (desviación 4).
 */
export const SeqSetOp = z.strictObject({
  op: z.literal("seq.set"),
  prefix: z.string().regex(/^[a-z]{1,8}$/),
  value: z.number().int().min(0).max(1_000_000_000),
});

/**
 * Unión de operaciones (`Op`). Discriminador `op`. Cada variante es estricta:
 * una clave desconocida es un error.
 *
 * Nota de contrato: además de las de A3, incluye `id` opcional en las de
 * creación (lo usa la inversa para restaurar entidades con su identificador),
 * `soffit.delete`, `dim.delete` y `note.delete`. Ver packages/ops-schema/README.md.
 */
export const Op = z.discriminatedUnion("op", [
  WallAddOp,
  WallDeleteOp,
  WallMarkDemolishOp,
  WallMoveOp,
  WallSetOp,
  OpeningAddOp,
  OpeningSetOp,
  OpeningDeleteOp,
  SoffitAddOp,
  SoffitDeleteOp,
  EquipmentPlaceOp,
  EquipmentMoveOp,
  EquipmentRemoveOp,
  DimAddOp,
  DimSetOp,
  DimDeleteOp,
  NoteAddOp,
  NoteDeleteOp,
  SeqSetOp,
]);

/** Lista cerrada de nombres de operación, en el orden de la unión. */
export const OP_NAMES = [
  "wall.add",
  "wall.delete",
  "wall.mark_demolish",
  "wall.move",
  "wall.set",
  "opening.add",
  "opening.set",
  "opening.delete",
  "soffit.add",
  "soffit.delete",
  "equipment.place",
  "equipment.move",
  "equipment.remove",
  "dim.add",
  "dim.set",
  "dim.delete",
  "note.add",
  "note.delete",
  "seq.set",
] as const;

export type Op = z.infer<typeof Op>;
export type OpName = Op["op"];
export type WallPatch = z.infer<typeof WallPatch>;
export type OpeningPatch = z.infer<typeof OpeningPatch>;
