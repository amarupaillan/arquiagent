import type { Wall } from "@arquiagent/ops-schema";

import { DEFAULT_SNAP_TOLERANCE_MM } from "./defaults.ts";
import type { Doc } from "./doc.ts";
import {
  add,
  cross,
  dist,
  dot,
  EPS,
  leftNormal,
  type Point,
  pointSegmentDistance,
  scale,
  signedArea,
  sub,
  unit,
} from "./geometry.ts";
import { detectRooms } from "./rooms.ts";

/** Lado libre de un recinto: la cara de uno o más muros alineados, vista desde dentro. */
export interface RoomSide {
  wall_ids: string[];
  /** Extremos de la cara interior, en el sentido del contorno. */
  a: Point;
  b: Point;
  /** Largo libre (luz) en mm. */
  length: number;
  /** Vector unitario hacia dentro del recinto. */
  inward: Point;
  /** Espesor del muro de este lado (mm). */
  thickness: number;
}

export interface InteriorRoom {
  id: string;
  wall_ids: string[];
  /** Contorno por la cara interior de los muros, mm. */
  polygon: Point[];
  sides: RoomSide[];
  /** Área libre, m². */
  area_m2: number;
}

interface Edge {
  from: Point;
  to: Point;
  dir: Point;
  wallIds: string[];
  half: number;
}

const PARALLEL = 1e-3;

/**
 * Recintos medidos por la cara interior de los muros (la "luz" que anota un arquitecto). Sale de
 * `detectRooms`, que trabaja con los ejes: cada lado se corre medio espesor hacia dentro.
 */
export function interiorRooms(doc: Doc): InteriorRoom[] {
  const rooms: InteriorRoom[] = [];
  for (const room of detectRooms(doc)) {
    const edges = mergeAligned(edgesOf(doc, room.polygon, room.boundary_wall_ids));
    if (edges.length < 3) continue;
    const corners = edges.map((edge, index) =>
      cornersBetween(edges[(index - 1 + edges.length) % edges.length] as Edge, edge),
    );
    const sides: RoomSide[] = [];
    const polygon: Point[] = [];
    edges.forEach((edge, index) => {
      const start = corners[index] as Point[];
      const next = corners[(index + 1) % corners.length] as Point[];
      const a = start[start.length - 1] as Point;
      const b = next[0] as Point;
      polygon.push(...start);
      if (dot(sub(b, a), edge.dir) < EPS) return;
      sides.push({
        wall_ids: edge.wallIds,
        a,
        b,
        length: dist(a, b),
        inward: leftNormal(edge.dir),
        thickness: edge.half * 2,
      });
    });
    const area = signedArea(polygon);
    if (area <= EPS) continue;
    rooms.push({
      id: room.id,
      wall_ids: room.boundary_wall_ids,
      polygon,
      sides,
      area_m2: area / 1_000_000,
    });
  }
  return rooms;
}

/** Largos libres de un muro: uno por cada recinto que lo ve. */
export function clearLengthsOf(doc: Doc, wallId: string): number[] {
  return interiorRooms(doc)
    .flatMap((room) => room.sides)
    .filter((side) => side.wall_ids.includes(wallId))
    .map((side) => side.length);
}

function edgesOf(doc: Doc, polygon: readonly Point[], wallIds: readonly string[]): Edge[] {
  const walls = wallIds
    .map((id) => doc.walls[id])
    .filter((wall): wall is Wall => wall !== undefined);
  const edges: Edge[] = [];
  polygon.forEach((from, index) => {
    const to = polygon[(index + 1) % polygon.length];
    if (to === undefined || dist(from, to) < EPS) return;
    const wall = wallUnder(walls, from, to);
    if (wall === undefined) return;
    edges.push({
      from,
      to,
      dir: unit(sub(to, from)),
      wallIds: [wall.id],
      half: wall.thickness / 2,
    });
  });
  return edges;
}

function wallUnder(walls: readonly Wall[], from: Point, to: Point): Wall | undefined {
  let best: Wall | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const wall of walls) {
    const d = pointSegmentDistance(from, wall.a, wall.b) + pointSegmentDistance(to, wall.a, wall.b);
    if (d < bestDistance) {
      best = wall;
      bestDistance = d;
    }
  }
  return bestDistance <= 4 * DEFAULT_SNAP_TOLERANCE_MM ? best : undefined;
}

/** Une tramos seguidos, alineados y del mismo espesor (un muro partido por una unión en T). */
function mergeAligned(edges: readonly Edge[]): Edge[] {
  const out: Edge[] = [];
  const joins = (p: Edge, q: Edge): boolean =>
    Math.abs(cross(p.dir, q.dir)) < PARALLEL &&
    dot(p.dir, q.dir) > 0 &&
    Math.abs(p.half - q.half) < EPS;
  const merge = (p: Edge, q: Edge): Edge => ({
    ...p,
    to: q.to,
    wallIds: [...new Set([...p.wallIds, ...q.wallIds])],
  });
  for (const edge of edges) {
    const last = out[out.length - 1];
    if (last !== undefined && joins(last, edge)) out[out.length - 1] = merge(last, edge);
    else out.push(edge);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && first !== undefined && last !== undefined && joins(last, first)) {
    out[0] = merge(last, first);
    out.pop();
  }
  return out;
}

/** Esquina entre dos lados corridos hacia dentro: un punto, o dos si son paralelos. */
function cornersBetween(previous: Edge, next: Edge): Point[] {
  const p = add(next.from, scale(leftNormal(previous.dir), previous.half));
  const q = add(next.from, scale(leftNormal(next.dir), next.half));
  const denominator = cross(previous.dir, next.dir);
  if (Math.abs(denominator) < PARALLEL) return [p, q];
  const t = cross(sub(q, p), next.dir) / denominator;
  return [add(p, scale(previous.dir, t))];
}
