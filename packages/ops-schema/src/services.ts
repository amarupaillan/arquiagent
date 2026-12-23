import { z } from "zod";

import { LIMITS } from "./limits.ts";
import { boundedMm, Id, Pt, State } from "./primitives.ts";

/**
 * Servicios que puede pedir un equipo o llegar a un punto. Son los mismos nombres que usa
 * `catalog_item.requirements`: si cambian aquí, cambian allá.
 */
export const ServiceKind = z.enum(["water_cold", "water_hot", "drain", "gas", "power", "exhaust"]);

/**
 * Lo que se sabe de un servicio que un equipo necesita, o que no necesita (`needed: false`). `value`
 * es el dato como viene en la ficha ("3/4 pulg.", "220 V"); aquí no se calcula nada con él. Sin
 * `source` es provisional.
 */
export const EquipmentNeed = z.strictObject({
  service: ServiceKind,
  needed: z.boolean(),
  value: z.string().min(1).max(LIMITS.needTextLength.max).optional(),
  source: z.string().min(1).max(LIMITS.needTextLength.max).optional(),
});

export const EquipmentNeeds = z
  .array(EquipmentNeed)
  .min(1)
  .max(ServiceKind.options.length)
  .refine(
    (needs) => new Set(needs.map((need) => need.service)).size === needs.length,
    "cada servicio va una sola vez",
  );

/** Dónde está el punto. En un muro, `side` es la cara mirando de `a` hacia `b`. */
export const ServiceHost = z.discriminatedUnion("on", [
  z.strictObject({
    on: z.literal("wall"),
    wall_id: Id,
    offset: boundedMm(0, LIMITS.coordAbsMm),
    side: z.enum(["left", "right"]),
    /** Altura sobre el piso. Sin dato no se inventa: queda por definir. */
    z: boundedMm(0, LIMITS.serviceHeightMm.max).optional(),
  }),
  z.strictObject({ on: z.literal("floor"), at: Pt }),
  z.strictObject({ on: z.literal("ceiling"), at: Pt }),
]);

/** Canaleta: va por el piso desde el punto hasta `to`. */
export const ServiceRun = z.strictObject({
  to: Pt,
  width: boundedMm(LIMITS.channelWidthMm.min, LIMITS.channelWidthMm.max),
});

/**
 * Punto de una instalación: una toma de agua, un enchufe, un desagüe, una canaleta. `equipment_ids`
 * son los equipos que sirve; vacío es un punto suelto.
 */
export const ServicePoint = z
  .strictObject({
    id: Id,
    service: ServiceKind,
    host: ServiceHost,
    run: ServiceRun.optional(),
    equipment_ids: z.array(Id).max(LIMITS.servicePointEquipment.max),
    label: z.string().min(LIMITS.labelLength.min).max(LIMITS.labelLength.max).optional(),
    state: State.optional(),
  })
  .refine(
    (point) => point.run === undefined || (point.service === "drain" && point.host.on === "floor"),
    "una canaleta es un desagüe del piso",
  );

export type ServiceKind = z.infer<typeof ServiceKind>;
export type EquipmentNeed = z.infer<typeof EquipmentNeed>;
export type ServiceHost = z.infer<typeof ServiceHost>;
export type ServiceRun = z.infer<typeof ServiceRun>;
export type ServicePoint = z.infer<typeof ServicePoint>;
