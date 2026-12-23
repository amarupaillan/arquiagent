import { z } from "zod";
import type { ScanGeometry } from "./geometry.ts";
import { EquipmentV2, InstallationV2, OpeningV2 } from "./result.ts";

/**
 * What the big model recognised in the photos of a scan: `levanta.scan_model.built.room`.
 *
 * It is made before anybody says how big the room is, so its millimetres come from a guess,
 * `mm_per_unit`. `scale-engine` multiplies them by the real scale over that guess: nothing here is
 * a real size until then, and no size says that it is.
 */
export const RecognisedRoom = z
  .strictObject({
    version: z.literal(1),
    /** The guess: how many millimetres a scan unit was taken for. */
    mm_per_unit: z.number().finite().positive(),
    /** One per opening of the geometry, in its order. */
    vanos: z.array(OpeningV2).max(100),
    equipos: z.array(EquipmentV2).max(200),
    instalaciones: z.array(InstallationV2).max(200),
    /** What a box is, with its article: "el horno". Only for boxes that are one whole thing. */
    names: z.record(z.string(), z.string().min(1).max(60)),
    /** Spanish, for the person. */
    avisos: z.array(z.string().min(1).max(500)).max(50),
  })
  .superRefine((room, ctx) => {
    const { vanos, equipos, instalaciones } = room;
    const sizes = [
      ...vanos.flatMap((v) => [v.desde, v.ancho, v.alto, v.antepecho]),
      ...equipos.flatMap((e) => [e.ancho, e.fondo, e.alto, e.base]),
      ...instalaciones.map((i) => i.altura),
    ];
    if (sizes.some(({ con, estimada }) => con !== undefined || estimada?.referencia)) {
      ctx.addIssue({ code: "custom", message: "una medida supuesta no nombra quién la midió" });
    }
    if ([...equipos, ...instalaciones].some(({ confirmado }) => confirmado)) {
      ctx.addIssue({ code: "custom", message: "nadie ha confirmado lo que reconoció la IA" });
    }
  });
export type RecognisedRoom = z.infer<typeof RecognisedRoom>;

/** It was made from this geometry: same openings, on the same walls, and boxes that exist. */
export function isOf(room: RecognisedRoom, geometry: ScanGeometry): boolean {
  const { walls, openings, boxes } = geometry;
  const known = new Set(boxes.map(({ id }) => id));
  return (
    room.vanos.length === openings.length &&
    room.vanos.every(({ muro }, i) => walls[muro]?.id === openings[i]?.wall) &&
    room.instalaciones.every(({ muro }) => muro === undefined || muro < walls.length) &&
    Object.keys(room.names).every((id) => known.has(id))
  );
}
