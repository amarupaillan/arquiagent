import type { Doc } from "../doc.ts";
import { sortedIds } from "../doc.ts";
import { clearance, type Face, faceCorner, faceToward } from "../attach.ts";
import { roomAt } from "../ceiling.ts";
import { DEFAULT_SNAP_TOLERANCE_MM } from "../defaults.ts";
import {
  add,
  dist,
  dot,
  EPS,
  type Point,
  pointSegmentDistance,
  scale,
  sub,
  unit,
  wallLength,
} from "../geometry.ts";
import { interiorRooms, type InteriorRoom } from "../interior.ts";
import { own } from "./body.ts";

/** Cara de muro contra la que se puede apoyar algo, con su largo libre. */
export interface Side {
  wallIds: string[];
  face: Face;
  a: Point;
  b: Point;
  length: number;
  room?: InteriorRoom | undefined;
}

export interface Corner {
  point: Point;
  sides: readonly [Side, Side];
  room?: InteriorRoom | undefined;
}

export const sidesOf = (room: InteriorRoom): Side[] =>
  room.sides.map((side) => ({
    wallIds: side.wall_ids,
    face: { point: side.a, dir: unit(sub(side.b, side.a)), normal: side.inward },
    a: side.a,
    b: side.b,
    length: side.length,
    room,
  }));

/**
 * Cara del muro que mira a la pieza. Manda el recinto en que está; si no está en ninguno que dé a
 * ese muro, la cara interior más cercana. Con muros que no cierran un recinto, la cara de su lado.
 */
export function sideOfWall(doc: Doc, wallId: string, p: Point): Side | undefined {
  const wall = own(doc.walls, wallId);
  if (wall === undefined) return undefined;
  const rooms = interiorRooms(doc);
  const here = roomAt(rooms, p);
  const seen = rooms.flatMap(sidesOf).filter((side) => side.wallIds.includes(wallId));
  const inHere = seen.filter((side) => side.room === here);
  const nearest = (list: Side[]): Side | undefined =>
    [...list].sort(
      (x, y) => pointSegmentDistance(p, x.a, x.b) - pointSegmentDistance(p, y.a, y.b),
    )[0];
  const found = nearest(inHere.length > 0 ? inHere : seen);
  if (found) return found;
  const face = faceToward(wall, p);
  const out = scale(face.normal, wall.thickness / 2);
  const [a, b] = [add(wall.a, out), add(wall.b, out)];
  return { wallIds: [wallId], face, a, b, length: wallLength(wall) };
}

/** De los muros alineados que forman una cara, el que queda frente a un punto. */
export const wallNear = (doc: Doc, side: Side, p: Point): string =>
  side.wallIds.reduce((best, id) => {
    const distance = (wallId: string): number => {
      const wall = own(doc.walls, wallId);
      return wall ? pointSegmentDistance(p, wall.a, wall.b) : Number.POSITIVE_INFINITY;
    };
    return distance(id) < distance(best) - EPS ? id : best;
  });

/**
 * Esquinas donde cabe una pieza (las que se abren menos de 180°): las del recinto en que está `p`,
 * o las de todos.
 */
export function cornersIn(doc: Doc, p?: Point): Corner[] {
  const rooms = interiorRooms(doc);
  if (rooms.length === 0) return openCorners(doc);
  const here = p && roomAt(rooms, p);
  return (here ? [here] : rooms).flatMap((room) => {
    const sides = sidesOf(room);
    return sides.flatMap((next, i): Corner[] => {
      const previous = sides[(i - 1 + sides.length) % sides.length] as Side;
      const inner = dot(next.face.dir, previous.face.normal) > 0.2;
      if (!inner || dist(previous.b, next.a) > 1) return [];
      return [{ point: next.a, sides: [previous, next], room }];
    });
  });
}

/** Sin recintos cerrados: donde se juntan dos muros, por el lado en que forman el ángulo menor. */
function openCorners(doc: Doc): Corner[] {
  const corners: Corner[] = [];
  const ids = sortedIds(doc.walls);
  ids.forEach((idA, i) => {
    for (const idB of ids.slice(i + 1)) {
      const corner = cornerOfWalls(doc, idA, idB);
      if (corner) corners.push(corner);
    }
  });
  return corners;
}

/** Esquina que forman dos muros que se tocan por un extremo, aunque no cierren un recinto. */
export function cornerOfWalls(doc: Doc, idA: string, idB: string): Corner | undefined {
  const a = own(doc.walls, idA);
  const b = own(doc.walls, idB);
  if (a === undefined || b === undefined || idA === idB) return undefined;
  for (const [fromA, toA] of [
    [a.a, a.b],
    [a.b, a.a],
  ] as const) {
    for (const [fromB, toB] of [
      [b.a, b.b],
      [b.b, b.a],
    ] as const) {
      if (dist(fromA, fromB) > DEFAULT_SNAP_TOLERANCE_MM) continue;
      const faceA = faceToward(a, toB);
      const faceB = faceToward(b, toA);
      const point = faceCorner(faceA, faceB);
      if (point === undefined || Math.abs(dot(faceA.dir, faceB.normal)) < 0.2) return undefined;
      const side = (id: string, face: Face, to: Point, thickness: number): Side => {
        const end = add(to, scale(face.normal, thickness / 2));
        return { wallIds: [id], face, a: point, b: end, length: dist(point, end) };
      };
      return {
        point,
        sides: [side(idA, faceA, toA, a.thickness), side(idB, faceB, toB, b.thickness)],
      };
    }
  }
  return undefined;
}

/** Vector unitario que se aleja de la esquina a lo largo de uno de sus lados. */
export function awayFrom(corner: Corner, side: Side): Point {
  const end = dist(corner.point, side.a) > dist(corner.point, side.b) ? side.a : side.b;
  return unit(sub(end, corner.point));
}

export interface Touch {
  wallId: string;
  face: Face;
}

/** Muros que la pieza está tocando ahora (a menos de 1 mm de su cara). */
export function touchedWalls(doc: Doc, outline: readonly Point[], center: Point): Touch[] {
  const touches: Touch[] = [];
  for (const wallId of sortedIds(doc.walls)) {
    const wall = doc.walls[wallId];
    if (wall === undefined || wall.kind === "demolish") continue;
    const face = faceToward(wall, center);
    if (Math.abs(clearance(face, outline)) > 1) continue;
    const along = outline.map((p) => dot(sub(p, wall.a), face.dir));
    const overlaps = Math.max(...along) > 1 && Math.min(...along) < wallLength(wall) - 1;
    if (overlaps) touches.push({ wallId, face });
  }
  return touches;
}
