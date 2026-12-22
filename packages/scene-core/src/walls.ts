import type { Wall } from "@arquiagent/ops-schema";

import { distance, isSimple, meetLines, segmentDistance } from "./polygon.ts";
import type { FaceName, Vec2 } from "./types.ts";

export interface WallOutline {
  readonly footprint: Vec2[];
  readonly edge_faces: FaceName[];
  /** Stretch of the axis where both faces exist: an opening has to fit in it. */
  readonly from: number;
  readonly to: number;
}

/** A wall this long or less is a slip of the hand (mm). */
export const SHORTEST = 1;
/** Ends closer than this are the same corner (mm). */
const JOIN = 20;
/** A corner sharper than this many thicknesses is cut square instead of ending in a needle. */
const MAX_MITRE = 3;

interface End {
  readonly wall: Wall;
  readonly at: "a" | "b";
  readonly point: Vec2;
  /** Unit vector from the corner into the wall. */
  readonly out: Vec2;
  readonly angle: number;
}

/** What the end of a wall looks like: the points from its `left` face to its `right` one. */
type Trim = Vec2[];

/**
 * `left` is the side of `leftNormal(b - a)`, the one doors and dimensions of the plan call left. With
 * `y` down it is on the right-hand side of somebody walking from `a` to `b`.
 */
const leftOf = (d: Vec2): Vec2 => ({ x: -d.y, y: d.x });

/**
 * Outline of each wall with its corners resolved: two walls that meet share the cut, a wall that
 * reaches another one half way stops at its face. Only walls that cross or run over each other in the
 * drawing overlap here too.
 */
export function wallOutlines(walls: readonly Wall[]): Map<string, WallOutline> {
  const usable = walls.filter((w) => distance(w.a, w.b) > SHORTEST);
  const ends = usable.flatMap((wall) => [endOf(wall, "a"), endOf(wall, "b")]);
  const trims = new Map<string, Trim>();
  const pending = new Set(ends);
  for (const end of ends) {
    if (!pending.has(end)) continue;
    const node = ends.filter((e) => pending.has(e) && distance(e.point, end.point) <= JOIN);
    for (const e of node) pending.delete(e);
    if (node.length === 1) {
      trims.set(key(end), stopAtFace(end, usable) ?? square(end));
    } else {
      const sorted = [...node].sort(
        (p, q) => p.angle - q.angle || (p.wall.id < q.wall.id ? -1 : 1),
      );
      sorted.forEach((e, i) => {
        const next = sorted[(i + 1) % sorted.length] as End;
        const prev = sorted[(i - 1 + sorted.length) % sorted.length] as End;
        trims.set(key(e), cornerTrim(e, prev, next, sorted.length));
      });
    }
  }
  const out = new Map<string, WallOutline>();
  for (const wall of usable) {
    const start = trims.get(`${wall.id}|a`) as Trim;
    const end = trims.get(`${wall.id}|b`) as Trim;
    out.set(wall.id, assemble(wall, start, end));
  }
  return out;
}

const key = (e: End): string => `${e.wall.id}|${e.at}`;

function endOf(wall: Wall, at: "a" | "b"): End {
  const [point, other] = at === "a" ? [wall.a, wall.b] : [wall.b, wall.a];
  const len = distance(point, other);
  const out = { x: (other.x - point.x) / len, y: (other.y - point.y) / len };
  return { wall, at, point, out, angle: Math.atan2(out.y, out.x) };
}

/**
 * The two faces seen from the corner into the wall. `plus` is on the side of growing angle. For the
 * end `a` that is the left face; for `b`, where the wall is seen backwards, the right one.
 */
const faceStart = (e: End, sign: 1 | -1): Vec2 => {
  const n = leftOf(e.out);
  const k = (sign * e.wall.thickness) / 2;
  return { x: e.point.x + n.x * k, y: e.point.y + n.y * k };
};

/** Order the points from the left face to the right one, whichever end it is. */
const leftToRight = (e: End, plus: Vec2, middle: Vec2[], minus: Vec2): Trim =>
  e.at === "a" ? [plus, ...middle, minus] : [minus, ...[...middle].reverse(), plus];

const square = (e: End): Trim => leftToRight(e, faceStart(e, 1), [], faceStart(e, -1));

function cornerTrim(e: End, prev: End, next: End, count: number): Trim {
  const plus = cornerPoint(e, 1, next);
  const minus = cornerPoint(e, -1, prev);
  // With two walls the cut is one straight line. With more, all of them meet at the centre.
  const middle = count === 2 && plus.mitred && minus.mitred ? [] : [e.point];
  return leftToRight(e, plus.point, middle, minus.point);
}

function cornerPoint(e: End, sign: 1 | -1, other: End): { point: Vec2; mitred: boolean } {
  const own = faceStart(e, sign);
  const theirs = faceStart(other, sign === 1 ? -1 : 1);
  // Walls in line, or nearly: each one ends square.
  const turn = Math.abs(e.out.x * other.out.y - e.out.y * other.out.x);
  if (turn < 0.1) return { point: own, mitred: false };
  const meet = meetLines(own, e.out, theirs, other.out);
  const limit = MAX_MITRE * Math.max(e.wall.thickness, other.wall.thickness);
  if (meet === undefined || distance(meet, e.point) > limit) return { point: own, mitred: false };
  return { point: meet, mitred: true };
}

/** A loose end that lands on another wall stops at the face of that wall. */
function stopAtFace(e: End, walls: readonly Wall[]): Trim | undefined {
  for (const through of walls) {
    if (through.id === e.wall.id) continue;
    if (segmentDistance(e.point, through.a, through.b) > through.thickness / 2 + JOIN) continue;
    const len = distance(through.a, through.b);
    const d = { x: (through.b.x - through.a.x) / len, y: (through.b.y - through.a.y) / len };
    const n = leftOf(d);
    const facing = e.out.x * n.x + e.out.y * n.y;
    if (Math.abs(facing) < 0.2) continue;
    const s = (e.point.x - through.a.x) * d.x + (e.point.y - through.a.y) * d.y;
    if (s < 0 || s > len) continue;
    const k = (Math.sign(facing) * through.thickness) / 2;
    const face = { x: through.a.x + n.x * k, y: through.a.y + n.y * k };
    const plus = meetLines(faceStart(e, 1), e.out, face, d);
    const minus = meetLines(faceStart(e, -1), e.out, face, d);
    if (plus === undefined || minus === undefined) continue;
    return leftToRight(e, plus, [], minus);
  }
  return undefined;
}

function assemble(wall: Wall, start: Trim, end: Trim): WallOutline {
  const len = distance(wall.a, wall.b);
  const d = { x: (wall.b.x - wall.a.x) / len, y: (wall.b.y - wall.a.y) / len };
  const along = (p: Vec2): number => (p.x - wall.a.x) * d.x + (p.y - wall.a.y) * d.y;
  // Along the left face, across the end, back along the right face, across the start.
  const footprint = [...end, ...[...start].reverse()];
  const edge_faces: FaceName[] = [
    ...end.slice(1).map((): FaceName => "end"),
    "right",
    ...start.slice(1).map((): FaceName => "start"),
    "left",
  ];
  const outline = {
    footprint,
    edge_faces,
    from: Math.max(...start.map(along)),
    to: Math.min(...end.map(along)),
  };
  // Two corners that would cross in a very short wall: keep the plain rectangle.
  if (outline.to - outline.from > 1 && isSimple(footprint)) return outline;
  const n = leftOf(d);
  const k = wall.thickness / 2;
  return {
    footprint: [
      { x: wall.b.x + n.x * k, y: wall.b.y + n.y * k },
      { x: wall.b.x - n.x * k, y: wall.b.y - n.y * k },
      { x: wall.a.x - n.x * k, y: wall.a.y - n.y * k },
      { x: wall.a.x + n.x * k, y: wall.a.y + n.y * k },
    ],
    edge_faces: ["end", "right", "start", "left"],
    from: 0,
    to: len,
  };
}
