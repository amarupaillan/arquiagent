import type { Ceiling, ProfilePoint } from "@arquiagent/ops-schema";

import { completeDoc, type Doc, sortedIds } from "./doc.ts";
import { clean, dot, EPS, type Point, pointInPolygon, signedArea, sub } from "./geometry.ts";
import { interiorRooms, type InteriorRoom } from "./interior.ts";

/** Recinto (por la cara interior de sus muros) que contiene un punto. Los bordes cuentan. */
export const roomAt = (rooms: readonly InteriorRoom[], p: Point): InteriorRoom | undefined =>
  rooms.find((room) => pointInPolygon(p, room.polygon));

export type CeilingSampler = (p: Point) => number | undefined;

/**
 * Altura del cielo sobre un punto, en mm desde el piso. Manda la zona más chica que lo cubre;
 * después el cielo de su recinto; después la altura general. `undefined`: nadie la ha dicho.
 * Un cielo que se demuele no cuenta.
 */
export function ceilingHeightAt(doc: Doc, p: Point): number | undefined {
  return ceilingSampler(doc)(p);
}

/** Igual que `ceilingHeightAt`, para consultar muchos puntos del mismo documento. */
export function ceilingSampler(
  source: Doc,
  rooms: readonly InteriorRoom[] = interiorRooms(source),
): CeilingSampler {
  const doc = completeDoc(source);
  const zones: Array<{ ceiling: Ceiling; polygon: readonly Point[]; area: number }> = [];
  const spaces: Array<{ ceiling: Ceiling; polygon: readonly Point[] }> = [];
  for (const id of sortedIds(doc.ceilings)) {
    const ceiling = doc.ceilings[id];
    if (ceiling === undefined || ceiling.state === "demolish") continue;
    if (ceiling.polygon !== undefined) {
      const area = Math.abs(signedArea(ceiling.polygon));
      zones.push({ ceiling, polygon: ceiling.polygon, area });
      continue;
    }
    const space = ceiling.space_id === undefined ? undefined : doc.spaces[ceiling.space_id];
    const room = space && roomAt(rooms, space.anchor);
    if (room) spaces.push({ ceiling, polygon: room.polygon });
  }
  zones.sort((x, y) => x.area - y.area);
  const covers = [...zones, ...spaces];
  return (p) => {
    const cover = covers.find((item) => pointInPolygon(p, item.polygon));
    return cover ? clean(shapeHeightAt(cover.ceiling.shape, p)) : doc.level.ceiling_h;
  };
}

/** Altura de una forma de cielo sobre un punto, sin mirar si lo cubre. */
export function shapeHeightAt(shape: Ceiling["shape"], p: Point): number {
  if (shape.kind === "flat") return shape.h;
  const angle = (shape.dir_deg * Math.PI) / 180;
  const u = dot(sub(p, shape.origin), { x: Math.cos(angle), y: Math.sin(angle) });
  return profileHeight(shape.points, u);
}

function profileHeight(points: readonly ProfilePoint[], u: number): number {
  const first = points[0] as ProfilePoint;
  const last = points[points.length - 1] as ProfilePoint;
  if (u <= first.u) return first.h;
  if (u >= last.u) return last.h;
  // Con dos puntos en el mismo `u` (un escalón) vale el tramo que empieza ahí.
  const index = points.findIndex((p, i) => p.u <= u && u < (points[i + 1]?.u ?? -Infinity));
  return spanHeight(points[index] as ProfilePoint, points[index + 1] as ProfilePoint, u);
}

/**
 * Altura dentro de un tramo. `bulge` es el de DXF: tan(barrido / 4), positivo si el arco va en
 * sentido antihorario visto con `u` a la derecha y `h` hacia arriba. O sea: negativo, el arco sube
 * sobre la cuerda; positivo, baja.
 */
function spanHeight(p: ProfilePoint, q: ProfilePoint, u: number): number {
  const du = q.u - p.u;
  const dh = q.h - p.h;
  const bulge = p.bulge ?? 0;
  if (Math.abs(bulge) < EPS) return p.h + (dh * (u - p.u)) / du;
  const k = (1 - bulge * bulge) / (4 * bulge);
  const centerU = p.u + du / 2 - dh * k;
  const centerH = p.h + dh / 2 + du * k;
  const radius = (Math.hypot(du, dh) * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  const rise = Math.sqrt(Math.max(0, radius * radius - (u - centerU) ** 2));
  return bulge < 0 ? centerH + rise : centerH - rise;
}
