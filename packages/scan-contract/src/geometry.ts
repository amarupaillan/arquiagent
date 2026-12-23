import { z } from "zod";

/**
 * What the reconstruction knows about a room, before anybody says how big it is.
 *
 * Axes, the same as Levanta: x right, y UP, z up from the finished floor, right-handed. Corners go
 * clockwise seen from above and walls are their inner faces.
 *
 * Lengths are in "scan units": the shape is right, the size is not. Nothing here is a millimetre.
 * `scale-engine` finds the one number (mm per scan unit) that turns this into a real room.
 */
const Id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/i);
const coord = z.number().finite().min(-1e4).max(1e4);
const length = z.number().finite().positive().max(1e4);
/** One standard deviation, in scan units. */
const sigma = z.number().finite().min(0).max(1e3);

export const Point3 = z.strictObject({ x: coord, y: coord, z: coord });
export type Point3 = z.infer<typeof Point3>;

export const Corner = z.strictObject({
  id: Id,
  x: coord,
  y: coord,
  sigma,
  /** false: nobody saw it; it comes from extending its two walls. */
  seen: z.boolean(),
});

export const ScanWall = z.strictObject({
  id: Id,
  from: Id,
  to: Id,
  /** Part of the wall that has reconstructed points on it, 0 to 1. */
  support: z.number().min(0).max(1),
  sigma,
  /** Only when both faces were seen, for example at a doorway. */
  thickness: length.optional(),
});

export const ScanOpening = z.strictObject({
  id: Id,
  wall: Id,
  /** Along the wall, from its `from` corner. */
  offset: z.number().finite().min(0).max(1e4),
  width: length,
  /** From the floor to the lower edge. 0 for a door. */
  bottom: z.number().finite().min(0).max(1e4),
  height: length,
  sigma,
  /** What the geometry suggests. The model decides with the photos. */
  hint: z.enum(["door", "window", "pass", "unknown"]),
});

/** Something that stands out from floor and walls: equipment, counters, pillars, ducts. */
export const ScanBox = z.strictObject({
  id: Id,
  /** Centre of the footprint. `z` is its lower face. */
  center: Point3,
  /** Along its front, before turning. */
  width: length,
  /** From front to back, before turning. */
  depth: length,
  height: length,
  /** Degrees, counterclockwise seen from above. At 0 its front looks towards -y. */
  angle: z.number().finite().min(-360).max(360),
  sigma,
  photos: z.array(Id).max(200),
});

export const ScanPhoto = z.strictObject({
  id: Id,
  /** Name inside the scan folder, never a path. */
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  width_px: z.number().int().positive().max(20_000),
  height_px: z.number().int().positive().max(20_000),
  position: Point3,
  /** Camera to room, unit quaternion [w, x, y, z]. The camera looks along +z, with y down. */
  rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  focal_px: z.number().positive().max(1e5),
  /** One of the few that the big model looks at. */
  key: z.boolean(),
  /** Walls, openings and boxes in view. */
  sees: z.array(Id).max(200),
});

export const GeometryWarning = z.strictObject({
  code: z.enum([
    "CORNER_NOT_SEEN",
    "WALL_WEAK",
    "CEILING_NOT_SEEN",
    "PHOTOS_NOT_PLACED",
    "FEW_POINTS",
    "ROOM_NOT_CLOSED",
    /** The outline may miss, add or repeat a part: photos outside it, a mirror, a space nobody walked. */
    "ROOM_DOUBTFUL",
  ]),
  ids: z.array(Id).max(200),
  /** Spanish, plain words: the person reads it. */
  message: z.string().min(1).max(300),
});

export const ScanGeometry = z
  .strictObject({
    version: z.literal(1),
    units: z.literal("scan"),
    engine: z.strictObject({ name: z.string().max(60), version: z.string().max(60) }),
    corners: z.array(Corner).min(3).max(60),
    walls: z.array(ScanWall).min(3).max(60),
    /** null: the ceiling was not seen. */
    ceiling: z.strictObject({ height: length, sigma }).nullable(),
    openings: z.array(ScanOpening).max(100),
    boxes: z.array(ScanBox).max(200),
    photos: z.array(ScanPhoto).max(400),
    warnings: z.array(GeometryWarning).max(100),
  })
  .superRefine((geometry, ctx) => {
    const { corners, walls, openings, boxes, photos } = geometry;
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    const every = [corners, walls, openings, boxes, photos].flatMap((list) =>
      list.map(({ id }) => id),
    );
    if (new Set(every).size !== every.length) fail("ids repetidos");
    if (walls.length !== corners.length) fail("tiene que haber un muro por esquina");
    walls.forEach((wall, i) => {
      const to = corners[(i + 1) % corners.length];
      if (wall.from !== corners[i]?.id || wall.to !== to?.id) {
        fail(`el muro ${wall.id} no une la esquina que le toca con la siguiente`);
      }
    });
    const lengths = new Map(
      walls.map((wall, i) => {
        const a = corners[i];
        const b = corners[(i + 1) % corners.length];
        return [wall.id, a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0];
      }),
    );
    for (const { id, wall, offset, width } of openings) {
      const along = lengths.get(wall);
      if (along === undefined) fail(`el vano ${id} está en un muro que no existe`);
      else if (offset + width > along * 1.001) fail(`el vano ${id} se sale de su muro`);
    }
    const area = corners.reduce((sum, { x, y }, i) => {
      const next = corners[(i + 1) % corners.length];
      return next ? sum + (next.x * y - x * next.y) : sum;
    }, 0);
    if (area <= 0) fail("las esquinas van en el sentido del reloj");
    const things = new Set([...walls, ...openings, ...boxes].map(({ id }) => id));
    const shots = new Set(photos.map(({ id }) => id));
    for (const photo of photos) {
      if (photo.sees.some((id) => !things.has(id)))
        fail(`la foto ${photo.id} ve algo que no existe`);
      const norm = Math.hypot(...photo.rotation);
      if (Math.abs(norm - 1) > 1e-3) fail(`la foto ${photo.id} trae un giro inválido`);
    }
    for (const box of boxes) {
      if (box.photos.some((id) => !shots.has(id)))
        fail(`el bulto ${box.id} nombra una foto que no existe`);
    }
  });
export type ScanGeometry = z.infer<typeof ScanGeometry>;
