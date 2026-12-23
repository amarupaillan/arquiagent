import { z } from "zod";

import { LIMITS } from "./limits.ts";
import { boundedMm, Id, Pt, Rotation } from "./primitives.ts";

const floorZ = boundedMm(LIMITS.floorZMm.min, LIMITS.floorZMm.max);

/**
 * Cómo es el piso de una zona. Las alturas se miden desde el piso de su recinto. En `ramp` y `steps`
 * se avanza en la dirección `dir_deg` (0 = hacia x, 90 = hacia y, que va hacia abajo) desde `from_z`
 * hasta `to_z`, de borde a borde de la zona; el último de los `count` peldaños queda en `to_z`.
 * `fall` baja `percent` por ciento hacia la canaleta `service_id` por los dos lados: `z` es la altura
 * del borde más lejano.
 */
export const FloorShape = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("flat"), z: floorZ }),
  z.strictObject({ kind: z.literal("ramp"), from_z: floorZ, to_z: floorZ, dir_deg: Rotation }),
  z.strictObject({
    kind: z.literal("steps"),
    from_z: floorZ,
    to_z: floorZ,
    dir_deg: Rotation,
    count: z.number().int().min(LIMITS.stepCount.min).max(LIMITS.stepCount.max),
  }),
  z.strictObject({
    kind: z.literal("fall"),
    z: floorZ,
    percent: z.number().finite().min(LIMITS.fallPercent.min).max(LIMITS.fallPercent.max),
    service_id: Id,
  }),
]);

/**
 * Zona del piso a otra altura. Se recorta a los muros. Donde se topan dos, manda la más chica. Dice
 * solo la altura: de qué material es el piso es otro dato.
 */
export const FloorLevel = z.strictObject({
  id: Id,
  polygon: z.array(Pt).min(LIMITS.floorLevelVertices.min).max(LIMITS.floorLevelVertices.max),
  name: z.string().min(LIMITS.labelLength.min).max(LIMITS.labelLength.max).optional(),
  shape: FloorShape,
});

export type FloorShape = z.infer<typeof FloorShape>;
export type FloorLevel = z.infer<typeof FloorLevel>;
