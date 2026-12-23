import type { Op, Wall } from "@arquiagent/ops-schema";

import { apply } from "../apply.ts";
import { DEFAULT_SNAP_TOLERANCE_MM as TOL } from "../defaults.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  centroid,
  clean,
  cleanPt,
  cross,
  dist,
  dot,
  EPS,
  type Point,
  pointInPolygon,
  pointSegmentDistance,
  scale,
  sub,
  unit,
} from "../geometry.ts";
import { interiorRooms, type InteriorRoom } from "../interior.ts";
import { nameOf } from "../names.ts";
import { stop } from "./stop.ts";

type End = "a" | "b";
interface WallEnd {
  wall: Wall;
  end: End;
}

const far = ({ wall, end }: WallEnd): Point => (end === "a" ? wall.b : wall.a);
const dirOf = (wall: Wall): Point => unit(sub(wall.b, wall.a));
/** Menos de unos 12° entre los dos: uno es la continuación del otro. */
const aligned = (p: Wall, q: Wall): boolean => Math.abs(cross(dirOf(p), dirOf(q))) < 0.2;

const wallsOf = (doc: Doc): Wall[] => sortedIds(doc.walls).map((id) => doc.walls[id] as Wall);

/**
 * Extremos de otros muros que se juntan en `p`. Si hay alguno justo ahí, uno que está a pocos
 * milímetros es otra unión: sin esto, correr un muro 5 mm y devolverlo arrastraría a su vecino.
 */
export function linksAt(walls: readonly Wall[], p: Point, skip: ReadonlySet<string>): WallEnd[] {
  const near = walls
    .filter((wall) => !skip.has(wall.id))
    .flatMap((wall) => (["a", "b"] as const).map((end) => ({ wall, end })))
    .filter(({ wall, end }) => dist(wall[end], p) <= TOL);
  const exact = near.filter(({ wall, end }) => dist(wall[end], p) <= EPS);
  return exact.length > 0 ? exact : near;
}

/** Muros en cuyo interior (no en un extremo) cae `p`: una unión en T. */
export const hostsAt = (walls: readonly Wall[], p: Point, skip: ReadonlySet<string>): Wall[] =>
  walls.filter(
    (wall) =>
      !skip.has(wall.id) &&
      dist(wall.a, p) > TOL &&
      dist(wall.b, p) > TOL &&
      pointSegmentDistance(p, wall.a, wall.b) <= TOL,
  );

/** Posición de `p` a lo largo de un muro, entre 0 y su largo si cae dentro. */
const alongOf = (wall: Wall, p: Point): number => dot(sub(p, wall.a), dirOf(wall));
const contains = (wall: Wall, p: Point): boolean =>
  alongOf(wall, p) >= -EPS && alongOf(wall, p) <= dist(wall.a, wall.b) + EPS;

/**
 * Operaciones que corren un muro `shift` de lado, sin torcer a nadie:
 * - los muros que siguen en su misma línea se corren con él (`companions`);
 * - los que llegan a él se alargan o se acortan por su propio eje;
 * - si en la punta hay otro muro que sostiene la esquina, la punta se desliza por el que ya está ahí;
 * - los vanos de los muros que cambian de largo se quedan en su lugar;
 * - un recinto cuyo punto quedaría al otro lado del muro conserva su nombre.
 */
export function moveWallOps(
  doc: Doc,
  id: string,
  shift: Point,
): { ops: Op[]; companions: string[] } {
  const walls = wallsOf(doc);
  const run = new Set([id]);
  for (const wallId of run) {
    const wall = doc.walls[wallId] as Wall;
    for (const p of [wall.a, wall.b]) {
      const links = linksAt(walls, p, run);
      const held = hostsAt(walls, p, run).length > 0 || links.some((l) => !aligned(l.wall, wall));
      if (!held) for (const link of links) run.add(link.wall.id);
    }
  }

  const moved = new Map<string, { a: Point; b: Point }>();
  const setEnd = ({ wall, end }: WallEnd, p: Point): void => {
    const current = moved.get(wall.id) ?? { a: wall.a, b: wall.b };
    moved.set(wall.id, { ...current, [end]: cleanPt(p) });
  };
  /** Donde la línea corrida del muro cruza el eje de otro. `from`: el punto donde se juntaban. */
  const crossing = (wall: Wall, other: Wall, from: Point): Point => {
    const dir = dirOf(wall);
    const axis = dirOf(other);
    if (Math.abs(dot(dir, axis)) < 1e-9) return add(from, shift);
    const t = cross(sub(add(wall.a, shift), from), dir) / cross(axis, dir);
    return add(from, scale(axis, t));
  };
  const stretch = (link: WallEnd, p: Point): void => {
    const keeps = dot(sub(p, far(link)), sub(link.wall[link.end], far(link)));
    if (keeps <= EPS)
      stop("El muro no se puede correr tanto: pasaría al otro lado del que llega a él.");
    setEnd(link, p);
  };

  for (const wallId of run) {
    const wall = doc.walls[wallId] as Wall;
    for (const end of ["a", "b"] as const) {
      const p = wall[end];
      const host = hostsAt(walls, p, run).find((other) => !aligned(other, wall));
      const links = linksAt(walls, p, run);
      const rails = links.filter((link) => !aligned(link.wall, wall));
      if (host) {
        const to = crossing(wall, host, p);
        if (!contains(host, to)) {
          stop("El muro no se puede correr tanto: se saldría del muro en que termina.");
        }
        setEnd({ wall, end }, to);
        continue;
      }
      const [rail] = rails;
      if (rail === undefined) {
        setEnd({ wall, end }, add(p, shift));
        continue;
      }
      const slide = rails.find((link) => contains(link.wall, crossing(wall, link.wall, p)));
      if (links.length > 1 && slide) {
        setEnd({ wall, end }, crossing(wall, slide.wall, p));
        continue;
      }
      setEnd({ wall, end }, crossing(wall, rail.wall, p));
      stretch(rail, crossing(wall, rail.wall, rail.wall[rail.end]));
    }
    // Muros que llegan al costado de este.
    for (const other of walls) {
      if (run.has(other.id) || aligned(other, wall)) continue;
      for (const end of ["a", "b"] as const) {
        const p = other[end];
        const joins = dist(p, wall.a) > TOL && dist(p, wall.b) > TOL;
        if (!joins || pointSegmentDistance(p, wall.a, wall.b) > TOL) continue;
        stretch({ wall: other, end }, crossing(wall, other, p));
      }
    }
  }

  const ops = [...moved].flatMap(([wallId, to]) =>
    wallOps(doc, doc.walls[wallId] as Wall, to, run.has(wallId) ? shift : { x: 0, y: 0 }),
  );
  run.delete(id);
  return { ops: [...ops, ...keepSpaces(doc, ops)], companions: [...run] };
}

/** Cambia los extremos de un muro y corrige sus vanos para que solo se muevan `shift`. */
export function wallOps(
  doc: Doc,
  wall: Wall,
  to: { a: Point; b: Point },
  shift: Point = { x: 0, y: 0 },
): Op[] {
  const patch = {
    ...(dist(to.a, wall.a) > EPS ? { a: cleanPt(to.a) } : {}),
    ...(dist(to.b, wall.b) > EPS ? { b: cleanPt(to.b) } : {}),
  };
  if (Object.keys(patch).length === 0) return [];
  const dir = unit(sub(to.b, to.a));
  const length = dist(to.a, to.b);
  const before: Op[] = [];
  const after: Op[] = [];
  const openings = sortedIds(doc.openings)
    .map((openingId) => doc.openings[openingId])
    .filter((opening) => opening !== undefined && opening.wall_id === wall.id)
    .map((opening) => opening as NonNullable<typeof opening>)
    .sort((x, y) => x.offset - y.offset);
  for (const opening of openings) {
    const start = add(add(wall.a, scale(dirOf(wall), opening.offset)), shift);
    const offset = clean(dot(sub(start, to.a), dir));
    if (offset < -EPS || offset + opening.width > length + EPS) {
      stop(`No se puede: ${nameOf(doc, opening.id)} no cabría en el muro que se acorta.`);
    }
    if (Math.abs(offset - opening.offset) < EPS) continue;
    const op: Op = {
      op: "opening.move",
      id: opening.id,
      wall_id: wall.id,
      offset: Math.max(0, offset),
    };
    // Se acercan al inicio antes de acortar el muro, y se alejan después de alargarlo.
    if (offset < opening.offset) before.push(op);
    else after.unshift(op);
  }
  // Un punto de instalación tampoco se corre solo porque su muro crezca o se acorte.
  for (const id of sortedIds(doc.services ?? {})) {
    const host = doc.services?.[id]?.host;
    if (host?.on !== "wall" || host.wall_id !== wall.id) continue;
    const start = add(add(wall.a, scale(dirOf(wall), host.offset)), shift);
    const offset = clean(Math.min(length, Math.max(0, dot(sub(start, to.a), dir))));
    if (Math.abs(offset - host.offset) < EPS) continue;
    const op: Op = { op: "service.set", id, patch: { host: { ...host, offset } } };
    if (offset < host.offset) before.push(op);
    else after.unshift(op);
  }
  return [...before, { op: "wall.set", id: wall.id, patch }, ...after];
}

/** El recinto se reconoce por un punto dentro de él: si el muro lo cruza, el punto vuelve adentro. */
function keepSpaces(doc: Doc, ops: readonly Op[]): Op[] {
  const result = apply(doc, ops);
  if (!result.ok) return [];
  const before = interiorRooms(doc);
  const after = interiorRooms(result.value);
  return sortedIds(doc.spaces).flatMap((id): Op[] => {
    const anchor = doc.spaces[id]?.anchor as Point;
    const old = before.find((room) => pointInPolygon(anchor, room.polygon));
    if (old === undefined) return [];
    const alike = (room: InteriorRoom): number => {
      const shared = room.wall_ids.filter((wallId) => old.wall_ids.includes(wallId)).length;
      return shared / new Set([...room.wall_ids, ...old.wall_ids]).size;
    };
    const [same] = [...after].sort((x, y) => alike(y) - alike(x));
    if (same === undefined || pointInPolygon(anchor, same.polygon)) return [];
    return [{ op: "space.set", id, patch: { anchor: cleanPt(innerPoint(same.polygon)) } }];
  });
}

/** Un punto cómodo dentro de un recinto: su centro, o el centro de un triángulo suyo si es en L. */
export function innerPoint(polygon: readonly Point[]): Point {
  const middle = centroid(polygon);
  if (pointInPolygon(middle, polygon, 0)) return middle;
  const n = polygon.length;
  const ears = polygon.map((p, i) =>
    centroid([polygon[(i - 1 + n) % n] as Point, p, polygon[(i + 1) % n] as Point]),
  );
  return ears.find((p) => pointInPolygon(p, polygon, 0)) ?? middle;
}
