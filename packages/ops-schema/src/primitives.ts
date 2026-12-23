import { z } from "zod";

import { LIMITS } from "./limits.ts";

const coord = z.number().finite().min(-LIMITS.coordAbsMm).max(LIMITS.coordAbsMm);

const bounded = (min: number, max: number) => z.number().finite().min(min).max(max);

/** Identificador estable de una entidad. No vacío y nunca `__proto__`. */
export const Id = z
  .string()
  .min(1)
  .max(LIMITS.idMaxLength)
  .refine((value) => value !== "__proto__", "el identificador no puede ser __proto__");

/** Punto en mm, eje del proyecto. */
export const Pt = z.strictObject({ x: coord, y: coord });

/** Desplazamiento en mm. */
export const Vec = z.strictObject({ x: coord, y: coord });

/** Dimensiones de un footprint de equipo en mm. */
export const Size = z.strictObject({
  w: bounded(LIMITS.equipmentSideMm.min, LIMITS.equipmentSideMm.max),
  d: bounded(LIMITS.equipmentSideMm.min, LIMITS.equipmentSideMm.max),
});

export const WallKind = z.enum(["existing", "new", "demolish"]);
/**
 * Estado de cualquier pieza frente a la obra: ya está, se construye o se retira. Es la misma lista
 * que `WallKind`: el muro la guarda en `kind` por historia; las demás entidades, en `state`.
 */
export const State = WallKind;
export const OpeningType = z.enum(["door", "window", "pass"]);
/** Lado de apertura de una puerta, medido desde `a` hacia `b` del muro. */
export const Swing = z.enum(["left", "right", "double"]);
/** Extremo del vano donde va la bisagra de una puerta: `start` es el más cercano a `a` del muro. */
export const Hinge = z.enum(["start", "end"]);
/**
 * Qué hoja lleva una puerta: `hinged` batiente (es la normal: sin dato, es esta), `swing` vaivén, abre
 * hacia los dos lados; `sliding` corredera, por fuera del muro; `strip` cortina de lamas; `cold_room`
 * la hoja gruesa de una cámara de frío.
 */
export const DoorLeaf = z.enum(["hinged", "swing", "sliding", "strip", "cold_room"]);
export const WallEnd = z.enum(["a", "b"]);
export const OpeningEdge = z.enum(["start", "end"]);
export const DimensionAnchor = z.enum(["from", "to", "center"]);

export const Rotation = bounded(LIMITS.rotationDeg.min, LIMITS.rotationDeg.max);

/**
 * Referencia a un punto del plano usada por las cotas.
 * - `point`: coordenada fija, no se puede mover con `dim.set`.
 * - `wall_end`: extremo `a` o `b` de un muro.
 * - `opening_edge`: borde `start` o `end` de un vano (fijo para `dim.set`).
 * - `equipment`: centro del footprint de un equipo.
 */
export const RefPoint = z.strictObject({ kind: z.literal("point"), at: Pt });
export const RefWallEnd = z.strictObject({
  kind: z.literal("wall_end"),
  wall_id: Id,
  end: WallEnd,
});
export const RefOpeningEdge = z.strictObject({
  kind: z.literal("opening_edge"),
  opening_id: Id,
  edge: OpeningEdge,
});
export const RefEquipment = z.strictObject({ kind: z.literal("equipment"), equipment_id: Id });

export const Ref = z.discriminatedUnion("kind", [
  RefPoint,
  RefWallEnd,
  RefOpeningEdge,
  RefEquipment,
]);
export type Pt = z.infer<typeof Pt>;
export type Vec = z.infer<typeof Vec>;
export type Size = z.infer<typeof Size>;
export type Id = z.infer<typeof Id>;
export type WallKind = z.infer<typeof WallKind>;
export type State = z.infer<typeof State>;
export type OpeningType = z.infer<typeof OpeningType>;
export type Swing = z.infer<typeof Swing>;
export type Hinge = z.infer<typeof Hinge>;
export type Ref = z.infer<typeof Ref>;
export type DimensionAnchor = z.infer<typeof DimensionAnchor>;

export { bounded as boundedMm };
