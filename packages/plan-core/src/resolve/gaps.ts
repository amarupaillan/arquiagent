import type { Pt } from "@arquiagent/ops-schema";

import { roomAt } from "../ceiling.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  clean,
  cleanPt,
  cross,
  dot,
  EPS,
  leftNormal,
  type Point,
  scale,
  sub,
  unit,
  wallPolygon,
} from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { axesOf, type Body, bodyOf, own } from "./body.ts";
import { apart, heightOf, othersOf, type Range, rangeOf } from "./neighbours.ts";
import { freeSpan, openingRange, wallOf } from "./openings.ts";
import { type Side, sidesOf, wallNear } from "./sides.ts";

/** Espacio libre desde un lado de la pieza hasta lo primero que tiene al frente. */
export interface Gap {
  /** Hacia dónde se mide. Correr la pieza `mm` en este sentido la deja tocando. */
  dir: Pt;
  mm: number;
  from: Pt;
  to: Pt;
  /** Muro, vano o equipo hasta el que se mide. */
  other: string;
}

/** Menos que esto es estar tocando, mm. */
const TOUCHING = 1;

/** Distancias de una pieza a lo que la rodea, por sus propios ejes. Lo que toca no aparece. */
export function gapsOf(doc: Doc, id: string): Gap[] {
  if (own(doc.walls, id)) return wallGaps(doc, id);
  if (own(doc.openings, id)) return openingGaps(doc, id);
  const body = bodyOf(doc, id);
  return body ? bodyGaps(doc, body) : [];
}

const gap = (dir: Point, from: Point, mm: number, other: string): Gap[] =>
  mm < TOUCHING
    ? []
    : [
        {
          dir: cleanPt(dir),
          mm: clean(mm),
          from: cleanPt(from),
          to: cleanPt(add(from, scale(dir, mm))),
          other,
        },
      ];

interface Edge {
  a: Point;
  b: Point;
  other: (at: Point) => string;
}

function bodyGaps(doc: Doc, body: Body): Gap[] {
  const { center, outline, id } = body;
  const faces = facesAround(doc, center);
  const level = heightOf(doc, id);
  const others = othersOf(doc, id).filter((other) => apart(level, heightOf(doc, other.id)) < -EPS);
  return axesOf(body.rotation)
    .flatMap((axis) => [axis, scale(axis, -1)])
    .flatMap((dir) => {
      const across = leftNormal(dir);
      const [mine, band] = [rangeOf(outline, dir), rangeOf(outline, across)];
      const wall = firstFace(faces, dir, mine.high, band) ?? hitFrom(center, dir, faces);
      const found = others.flatMap((other) => {
        const [theirs, row] = [rangeOf(other.outline, dir), rangeOf(other.outline, across)];
        const mm = theirs.low - mine.high;
        if (apart(band, row) > -EPS || mm < -EPS) return [];
        return [{ mm, at: middle(band, row), other: other.id }];
      });
      if (wall) found.push({ mm: wall.far - mine.high, at: wall.at, other: wall.other });
      const [near] = found.sort((x, y) => x.mm - y.mm);
      if (near === undefined) return [];
      const from = add(scale(dir, mine.high), scale(across, near.at));
      return gap(dir, from, near.mm, near.other);
    });
}

interface Reached {
  /** Hasta dónde llega, medido en el sentido en que se mira. */
  far: number;
  at: number;
  other: string;
}

/** La primera cara de muro frente a todo el ancho de la pieza, no solo frente a su centro. */
function firstFace(
  faces: readonly Edge[],
  dir: Point,
  from: number,
  band: Range,
): Reached | undefined {
  const across = leftNormal(dir);
  let best: Reached | undefined;
  for (const { a, b, other } of faces) {
    const [start, end] = [dot(a, across), dot(b, across)];
    const row = rangeOf([a, b], across);
    // De canto no tapa nada: lo que va a lo largo pasa por el lado.
    if (row.high - row.low < EPS || apart(band, row) > -EPS) continue;
    const at = (side: number): number => {
      const part = (side - start) / (end - start);
      return dot(a, dir) + (dot(b, dir) - dot(a, dir)) * part;
    };
    const [low, high] = [Math.max(band.low, row.low), Math.min(band.high, row.high)];
    const [first, last] = [at(low), at(high)];
    const far = Math.min(first, last);
    if (far < from - EPS || (best && far >= best.far - EPS)) continue;
    const side = Math.abs(first - last) < EPS ? (low + high) / 2 : first < last ? low : high;
    best = { far, at: side, other: other(add(scale(dir, far), scale(across, side))) };
  }
  return best;
}

/** Lo que hay justo frente al centro. */
function hitFrom(center: Point, dir: Point, faces: readonly Edge[]): Reached | undefined {
  const found = hit(center, dir, faces);
  return (
    found && {
      far: dot(center, dir) + found.t,
      at: dot(center, leftNormal(dir)),
      other: found.other,
    }
  );
}

/** Al medio de lo que comparten dos franjas. */
const middle = (a: Range, b: Range): number =>
  (Math.max(a.low, b.low) + Math.min(a.high, b.high)) / 2;

/** Las caras de muro que se ven desde un punto: las de su recinto o, sin recinto, todas. */
function facesAround(doc: Doc, at: Point): Edge[] {
  const room = roomAt(interiorRooms(doc), at);
  if (room) return sidesOf(room).map((side) => edgeOf(doc, side));
  return sortedIds(doc.walls).flatMap((id) => {
    const wall = own(doc.walls, id);
    if (wall === undefined) return [];
    const corners = wallPolygon(wall);
    return corners.map((a, i) => ({
      a,
      b: corners[(i + 1) % corners.length] as Point,
      other: () => id,
    }));
  });
}
const edgeOf = (doc: Doc, side: Side): Edge => ({
  a: side.a,
  b: side.b,
  other: (at) => wallNear(doc, side, at),
});

/** Lo primero que toca un rayo, y a qué distancia. */
function hit(
  from: Point,
  dir: Point,
  edges: readonly Edge[],
): { t: number; other: string } | undefined {
  let best: { t: number; other: string } | undefined;
  for (const { a, b, other } of edges) {
    const along = sub(b, a);
    const turn = cross(dir, along);
    if (Math.abs(turn) < EPS) continue;
    const t = cross(sub(a, from), along) / turn;
    const s = cross(sub(a, from), dir) / turn;
    if (t < EPS || s < -EPS || s > 1 + EPS || (best && t >= best.t)) continue;
    best = { t, other: other(add(from, scale(dir, t))) };
  }
  return best;
}

/** Un muro mide hasta el muro del frente: lo apoyado en él se corre con él. */
function wallGaps(doc: Doc, id: string): Gap[] {
  return interiorRooms(doc).flatMap((room) => {
    const sides = sidesOf(room);
    return sides
      .filter((side) => side.wallIds.includes(id))
      .slice(0, 1)
      .flatMap((side) => {
        const from = scale(add(side.a, side.b), 0.5);
        const { normal } = side.face;
        const front = sides.filter((other) => other !== side).map((other) => edgeOf(doc, other));
        const found = hit(from, normal, front);
        return found ? gap(normal, from, found.t, found.other) : [];
      });
  });
}

/** Un vano mide hasta donde puede correr por su muro: la esquina o el vano vecino. */
function openingGaps(doc: Doc, id: string): Gap[] {
  const opening = own(doc.openings, id);
  if (opening === undefined) return [];
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  const [start, end] = [opening.offset, opening.offset + opening.width];
  const [low, last] = openingRange(doc, opening);
  const high = last + opening.width;
  const [from, to] = freeSpan(doc, wall, (start + end) / 2);
  const at = (offset: number): Point => add(wall.a, scale(dir, offset));
  const beside = (offset: number): string =>
    Object.values(doc.openings).find(
      (other) =>
        other.id !== id &&
        other.wall_id === wall.id &&
        (Math.abs(other.offset - offset) < TOUCHING ||
          Math.abs(other.offset + other.width - offset) < TOUCHING),
    )?.id ?? wall.id;
  return [
    ...gap(dir, at(end), high - end, high < to - EPS ? beside(high) : wall.id),
    ...gap(scale(dir, -1), at(start), start - low, low > from + EPS ? beside(low) : wall.id),
  ];
}
