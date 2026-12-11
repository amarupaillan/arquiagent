import { z } from "zod";

import { LIMITS } from "./limits.ts";
import {
  boundedMm,
  Hinge,
  Id,
  OpeningType,
  Pt,
  Ref,
  Rotation,
  Size,
  Swing,
  WallKind,
} from "./primitives.ts";

const wallThickness = boundedMm(LIMITS.wallThicknessMm.min, LIMITS.wallThicknessMm.max);
const wallHeight = boundedMm(LIMITS.wallHeightMm.min, LIMITS.wallHeightMm.max);
const openingWidth = boundedMm(LIMITS.openingWidthMm.min, LIMITS.openingWidthMm.max);
const openingOffset = boundedMm(0, LIMITS.coordAbsMm);
const sillHead = boundedMm(LIMITS.openingSillHeadMm.min, LIMITS.openingSillHeadMm.max);

/** Muro: eje `a`→`b` y espesor. Unidades mm. */
export const Wall = z.strictObject({
  id: Id,
  a: Pt,
  b: Pt,
  thickness: wallThickness,
  height: wallHeight.optional(),
  kind: WallKind,
});

/**
 * Vano alojado en un muro. `offset` se mide desde `a` del muro. `hinge` es opcional: sin él, la
 * bisagra va al inicio del vano, o al final si `swing` es `right`.
 */
export const Opening = z.strictObject({
  id: Id,
  wall_id: Id,
  offset: openingOffset,
  width: openingWidth,
  type: OpeningType,
  swing: Swing.optional(),
  hinge: Hinge.optional(),
  sill: sillHead.optional(),
  head: sillHead.optional(),
});

/** Cenefa: polígono que baja `drop` desde el cielo. */
export const Soffit = z.strictObject({
  id: Id,
  polygon: z.array(Pt).min(LIMITS.soffitVertices.min).max(LIMITS.soffitVertices.max),
  drop: boundedMm(LIMITS.soffitDropMm.min, LIMITS.soffitDropMm.max),
  depth: boundedMm(LIMITS.soffitDepthMm.min, LIMITS.soffitDepthMm.max).optional(),
});

/**
 * Equipo. `position` es el centro del footprint. `provisional` es true cuando
 * no viene de catálogo (dato sin confirmar; bloquea la entrega).
 */
export const Equipment = z.strictObject({
  id: Id,
  catalog_id: Id.optional(),
  label: z.string().min(LIMITS.labelLength.min).max(LIMITS.labelLength.max),
  footprint: Size,
  position: Pt,
  rotation: Rotation,
  provisional: z.boolean(),
});

/** Cota entre dos referencias. `offset` es la distancia de la línea de cota al objeto. */
export const Dimension = z.strictObject({
  id: Id,
  from_ref: Ref,
  to_ref: Ref,
  offset: boundedMm(-LIMITS.dimensionOffsetAbsMm, LIMITS.dimensionOffsetAbsMm),
  value_override: boundedMm(LIMITS.dimensionValueMm.min, LIMITS.dimensionValueMm.max).optional(),
});

/** Nota de texto ligada a posición y, opcionalmente, a trazos del lápiz. */
export const Note = z.strictObject({
  id: Id,
  position: Pt,
  text: z.string().min(LIMITS.noteTextLength.min).max(LIMITS.noteTextLength.max),
  stroke_ids: z.array(Id),
});

/** Recinto derivado de los muros (no se guarda como entidad en `Doc`). */
export const Room = z.strictObject({
  id: Id,
  name: z.string().min(LIMITS.roomNameLength.min).max(LIMITS.roomNameLength.max),
  boundary_wall_ids: z
    .array(Id)
    .min(LIMITS.roomBoundaryWalls.min)
    .max(LIMITS.roomBoundaryWalls.max),
});

/** Calco de fondo (imagen, PDF o DXF). No lo modifican operaciones en W10. */
export const Underlay = z.strictObject({
  id: Id,
  kind: z.enum(["image", "pdf", "dxf"]),
  url: z.string().min(LIMITS.urlLength.min).max(LIMITS.urlLength.max),
  transform: z.strictObject({
    translate: Pt,
    scale: boundedMm(LIMITS.underlayScale.min, LIMITS.underlayScale.max),
    rotation: Rotation,
  }),
  size: z.strictObject({
    w: boundedMm(LIMITS.underlaySideMm.min, LIMITS.underlaySideMm.max),
    h: boundedMm(LIMITS.underlaySideMm.min, LIMITS.underlaySideMm.max),
  }),
  opacity: boundedMm(LIMITS.underlayOpacity.min, LIMITS.underlayOpacity.max),
});

export type Wall = z.infer<typeof Wall>;
export type Opening = z.infer<typeof Opening>;
export type Soffit = z.infer<typeof Soffit>;
export type Equipment = z.infer<typeof Equipment>;
export type Dimension = z.infer<typeof Dimension>;
export type Note = z.infer<typeof Note>;
export type Room = z.infer<typeof Room>;
export type Underlay = z.infer<typeof Underlay>;
