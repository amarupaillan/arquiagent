import type { FloorLevel } from "@arquiagent/ops-schema";

import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  centroid,
  cross,
  dist,
  dot,
  type Point,
  pointInPolygon,
  pointSegmentDistance,
  scale,
  sub,
} from "../geometry.ts";
import type { InteriorRoom } from "../interior.ts";
import { textWidth } from "../labels.ts";
import { levelsInOrder } from "./floor.ts";
import { type LevelPart, partsOf } from "./shape.ts";

export interface DrawingLevel {
  /** Id del desnivel, o del recinto si es el piso entero. */
  id: string;
  polygon: Point[];
  /** Cantos de los peldaños. */
  lines: Array<[Point, Point]>;
  /** Hacia dónde sube una rampa o una grada, o hacia dónde cae el piso. */
  arrows: Array<[Point, Point]>;
  text: { at: Point; value: string; size: number; box: Point[] };
}

/** "+0,15", "−0,05": la altura como se anota en un plano, en metros. */
export const signedMetres = (mm: number): string =>
  `${mm < 0 ? "−" : "+"}${(Math.abs(mm) / 1000).toFixed(mm % 10 === 0 ? 2 : 3).replace(".", ",")}`;

export function levelText({ name, shape }: Pick<FloorLevel, "name" | "shape">, base = 0): string {
  const text = ((): string => {
    switch (shape.kind) {
      case "flat":
        return signedMetres(base + shape.z);
      case "ramp":
        return `${signedMetres(base + shape.from_z)} a ${signedMetres(base + shape.to_z)}`;
      case "steps":
        return `${shape.count === 1 ? "1 grada" : `${shape.count} gradas`} ${signedMetres(base + shape.to_z)}`;
      case "fall":
        return `cae ${String(shape.percent).replace(".", ",")} %`;
    }
  })();
  return name === undefined ? text : `${name} ${text}`;
}

interface Options {
  textMm: number;
  /** Lo que el texto debería esquivar. */
  busy: ReadonlyArray<readonly Point[]>;
  walls: ReadonlyArray<readonly Point[]>;
}

export function drawLevels(
  doc: Doc,
  rooms: readonly InteriorRoom[],
  { textMm, busy, walls }: Options,
): DrawingLevel[] {
  const taken = [...busy];
  const outlines = Object.values(doc.floor_levels ?? {}).map((level) => level.polygon);
  const write = (
    polygon: readonly Point[],
    value: string,
    own: ReadonlyArray<readonly Point[]> = [],
  ): DrawingLevel["text"] => {
    const size = textMm * 0.85;
    const half = { x: (textWidth(value) * size) / 2, y: size * 0.6 };
    const at =
      clearSpot(polygon, [...taken, ...own], half) ??
      spotBeside(polygon, [...taken, ...outlines, ...walls], half) ??
      centroid(polygon);
    const box = [
      { x: at.x - half.x, y: at.y - half.y },
      { x: at.x + half.x, y: at.y - half.y },
      { x: at.x + half.x, y: at.y + half.y },
      { x: at.x - half.x, y: at.y + half.y },
    ];
    taken.push(box);
    return { at, value, size, box };
  };
  const spaceOf = (room: InteriorRoom) =>
    sortedIds(doc.spaces)
      .map((id) => doc.spaces[id])
      .find((space) => space && pointInPolygon(space.anchor, room.polygon));
  const whole = rooms.flatMap((room): DrawingLevel[] => {
    const space = spaceOf(room);
    if (!space?.floor_z) return [];
    const { polygon } = room;
    const text = write(polygon, signedMetres(space.floor_z));
    return [{ id: space.id, polygon, lines: [], arrows: [], text }];
  });
  // La más grande primero: la chica se dibuja encima.
  const zones = levelsInOrder(doc)
    .reverse()
    .map((level): DrawingLevel => {
      const polygon = level.polygon.map((p) => ({ x: p.x, y: p.y }));
      const middle = centroid(polygon);
      const home = rooms.find((room) => pointInPolygon(middle, room.polygon));
      const base = (home && spaceOf(home)?.floor_z) ?? 0;
      const parts = partsOf(doc, level);
      const [lines, arrows] = [stepLines(level, parts), arrowsOf(level, parts)];
      const text = write(polygon, levelText(level, base), [...lines, ...arrows]);
      return { id: level.id, polygon, lines, arrows, text };
    });
  return [...whole, ...zones];
}

/** El canto entre cada peldaño y el siguiente, recortado a la zona. */
function stepLines(level: FloorLevel, parts: readonly LevelPart[]): Array<[Point, Point]> {
  if (level.shape.kind !== "steps") return [];
  return parts.slice(1).flatMap(({ region }) => {
    const [a, , , b] = region ?? [];
    return a && b ? chords(level.polygon, a, b) : [];
  });
}

/** Pedazos de la recta que pasa por `a` y `b` que quedan dentro del contorno. */
export function chords(polygon: readonly Point[], a: Point, b: Point): Array<[Point, Point]> {
  const dir = sub(b, a);
  const hits = polygon.flatMap((p, i) => {
    const side = sub(polygon[(i + 1) % polygon.length] as Point, p);
    const turn = cross(dir, side);
    if (Math.abs(turn) < 1e-9) return [];
    const t = cross(sub(p, a), side) / turn;
    const s = cross(sub(p, a), dir) / turn;
    return s >= 0 && s < 1 ? [t] : [];
  });
  hits.sort((x, y) => x - y);
  const out: Array<[Point, Point]> = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const [from, to] = [hits[i] as number, hits[i + 1] as number];
    if (to - from > 1e-9) out.push([add(a, scale(dir, from)), add(a, scale(dir, to))]);
  }
  return out;
}

function arrowsOf(level: FloorLevel, parts: readonly LevelPart[]): Array<[Point, Point]> {
  const { polygon, shape } = level;
  if (shape.kind === "flat") return [];
  const along = (part: LevelPart, up: boolean): Array<[Point, Point]> => {
    const middle = centroid(polygon);
    const [chord] = chords(polygon, middle, add(middle, scale(part.dir, 1000)));
    if (chord === undefined) return [];
    const at = (t: number): Point => add(chord[0], scale(sub(chord[1], chord[0]), t));
    return [up ? [at(0.15), at(0.85)] : [at(0.85), at(0.15)]];
  };
  const [first] = parts;
  if (first === undefined) return [];
  if (shape.kind !== "fall") return along(first, shape.to_z > shape.from_z);
  // El agua corre hacia la canaleta, desde cada lado.
  const middle = centroid(polygon);
  return parts.flatMap((part): Array<[Point, Point]> => {
    const across = dot(sub(middle, part.origin), { x: -part.dir.y, y: part.dir.x });
    const foot = add(part.origin, scale({ x: -part.dir.y, y: part.dir.x }, across));
    const far = Math.max(...polygon.map((p) => dot(sub(p, part.origin), part.dir)));
    if (far < 1) return [];
    return [[add(foot, scale(part.dir, far * 0.8)), add(foot, scale(part.dir, far * 0.25))]];
  });
}

const SPOTS = 11;

/** El lugar más despejado de la zona para escribir. `undefined`: adentro no cabe. */
function clearSpot(
  polygon: readonly Point[],
  busy: ReadonlyArray<readonly Point[]>,
  half: Point,
): Point | undefined {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const middle = centroid(polygon);
  let best: { at: Point; room: number } | undefined;
  for (let i = 1; i < SPOTS; i += 1) {
    for (let j = 1; j < SPOTS; j += 1) {
      const at = { x: x0 + ((x1 - x0) * i) / SPOTS, y: y0 + ((y1 - y0) * j) / SPOTS };
      if (!pointInPolygon(at, polygon)) continue;
      const edge = Math.min(...[...busy, polygon].map((other) => gapTo(at, other, half)));
      const inside = busy.some((other) => pointInPolygon(at, other)) ? 0 : edge;
      // Entre dos lugares igual de despejados, el más cercano al centro.
      const room = Math.min(inside, half.y * 3) - dist(at, middle) * 1e-3;
      if (inside > 0 && (best === undefined || room > best.room)) best = { at, room };
    }
  }
  return best?.at;
}

/** Al lado de una zona angosta: abajo, arriba, a la derecha o a la izquierda. */
function spotBeside(
  polygon: readonly Point[],
  busy: ReadonlyArray<readonly Point[]>,
  half: Point,
): Point | undefined {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const middle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const pad = half.y * 0.5;
  return [
    ...[y1 + half.y + pad, y0 - half.y - pad].flatMap((y) =>
      [middle.x, x1 - half.x - half.y * 1.2, x0 + half.x + half.y * 1.2].map((x) => ({ x, y })),
    ),
    { x: x1 + half.x + pad, y: middle.y },
    { x: x0 - half.x - pad, y: middle.y },
  ].find((at) => busy.every((other) => !pointInPolygon(at, other) && gapTo(at, other, half) > 0));
}

/** Distancia del texto a un contorno, contando que es más ancho que alto. */
function gapTo(at: Point, other: readonly Point[], half: Point): number {
  const probes = [-1, -0.5, 0, 0.5, 1].map((k) => ({ x: at.x + half.x * k, y: at.y }));
  return Math.min(
    ...probes.flatMap((p) =>
      other.map((a, i) => {
        const near = pointSegmentDistance(p, a, other[(i + 1) % other.length] as Point);
        return near - half.y;
      }),
    ),
  );
}
