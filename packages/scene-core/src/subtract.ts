import { area2, cleanPolygon, polygonArea, triangulate } from "./polygon.ts";
import type { Vec2 } from "./types.ts";

/**
 * What is left of an outline after taking others away, as simple outlines that do not overlap. A
 * hole in the middle leaves two pieces that meet in a line, because a solid here has no holes.
 */
export function subtract(whole: readonly Vec2[], holes: readonly (readonly Vec2[])[]): Vec2[][] {
  let pieces = convexParts(whole);
  for (const hole of holes) {
    for (const cutter of convexParts(hole)) pieces = pieces.flatMap((p) => minus(p, cutter));
  }
  return merge(pieces);
}

/** Smaller than this is a leftover of the cut (mm²). A bigger one lost would leave its side open. */
const SCRAP = 0.01;
/** Points closer than this are the same (mm). */
const SAME = 0.02;

const positive = (ring: readonly Vec2[]): Vec2[] =>
  area2(ring) < 0 ? [...ring].reverse() : [...ring];

const convexParts = (ring: readonly Vec2[]): Vec2[][] => {
  const turned = positive(ring);
  return triangulate(turned)
    .map((t) => t.map((i) => turned[i] as Vec2))
    .filter((t) => polygonArea(t) > SCRAP);
};

/** Distance to the line through a and b, positive on its inner side. */
const side = (a: Vec2, b: Vec2, p: Vec2): number =>
  ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);

function half(ring: readonly Vec2[], a: Vec2, b: Vec2, sign: 1 | -1): Vec2[] {
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length] as Vec2;
    const [dp, dq] = [side(a, b, p) * sign, side(a, b, q) * sign];
    const t = dp / (dp - dq);
    const crosses = (dp > 0 && dq < 0) || (dp < 0 && dq > 0);
    return [
      ...(dp >= 0 ? [p] : []),
      ...(crosses ? [{ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }] : []),
    ];
  });
}

/** Both convex and turning the positive way. */
function minus(piece: readonly Vec2[], cutter: readonly Vec2[]): Vec2[][] {
  const out: Vec2[][] = [];
  let rest = [...piece];
  cutter.forEach((a, i) => {
    if (rest.length < 3) return;
    const b = cutter[(i + 1) % cutter.length] as Vec2;
    const outside = half(rest, a, b, -1);
    if (outside.length >= 3 && polygonArea(outside) > SCRAP) out.push(outside);
    rest = half(rest, a, b, 1);
  });
  // Nothing of it was inside: it stays in one piece.
  return rest.length < 3 || polygonArea(rest) <= SCRAP ? [[...piece]] : out;
}

/** Joins the pieces that share a side. */
function merge(pieces: readonly (readonly Vec2[])[]): Vec2[][] {
  if (pieces.length === 0) return [];
  const points: Vec2[] = [];
  const index = (p: Vec2): number => {
    const known = points.findIndex((q) => Math.hypot(p.x - q.x, p.y - q.y) < SAME);
    return known >= 0 ? known : points.push(p) - 1;
  };
  const rings = pieces.map((ring) => ring.map(index));
  const sides = new Set<string>();
  for (const ring of rings) {
    ring.forEach((from, i) => {
      const to = ring[(i + 1) % ring.length] as number;
      const [a, b] = [points[from] as Vec2, points[to] as Vec2];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (from === to || length === 0) return;
      const along = (p: Vec2): number =>
        ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
      const stops = points
        .map((p, k) => ({ k, s: along(p), off: Math.abs(side(a, b, p)) }))
        .filter(({ s, off }) => off < SAME && s > SAME && s < length - SAME)
        .sort((p, q) => p.s - q.s)
        .map(({ k }) => k);
      const path = [from, ...stops, to];
      for (let k = 0; k + 1 < path.length; k += 1) {
        const [p, q] = [path[k] as number, path[k + 1] as number];
        if (!sides.delete(`${q} ${p}`)) sides.add(`${p} ${q}`);
      }
    });
  }
  const loops = walk(
    [...sides].map((s) => s.split(" ").map(Number) as [number, number]),
    points,
  );
  const hole = loops.find((l) => area2(l) < 0 && polygonArea(l) > SCRAP);
  if (hole !== undefined) {
    const xs = hole.map((p) => p.x);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const [a, b] = [
      { x, y: 0 },
      { x, y: 1 },
    ];
    return ([1, -1] as const).flatMap((sign) =>
      merge(
        pieces
          .map((p) => half(p, a, b, sign))
          .filter((p) => p.length > 2 && polygonArea(p) > SCRAP),
      ),
    );
  }
  return loops.map(cleanPolygon).filter((l) => l.length >= 3 && polygonArea(l) > 100);
}

/** Closed paths. Where several sides leave a point, the sharpest turn keeps two loops apart. */
function walk(sides: readonly [number, number][], points: readonly Vec2[]): Vec2[][] {
  const left = new Map<number, number[]>();
  for (const [from, to] of sides) left.set(from, [...(left.get(from) ?? []), to]);
  const loops: Vec2[][] = [];
  for (const start of left.keys()) {
    while ((left.get(start)?.length ?? 0) > 0) {
      const loop: number[] = [];
      let from = start;
      let before: number | undefined;
      do {
        const ways = left.get(from) ?? [];
        const [a, b] = [points[before ?? from] as Vec2, points[from] as Vec2];
        const turn = (to: number): number => {
          const c = points[to] as Vec2;
          const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y];
          return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
        };
        const next = [...ways].sort((p, q) => turn(q) - turn(p))[0];
        if (next === undefined) break;
        ways.splice(ways.indexOf(next), 1);
        loop.push(from);
        [before, from] = [from, next];
        // Back at a point of this same path: what closed there is a loop of its own.
        const again = loop.indexOf(from);
        if (again > 0) loops.push(loop.splice(again).map((i) => points[i] as Vec2));
      } while (from !== start);
      if (loop.length > 0) loops.push(loop.map((i) => points[i] as Vec2));
    }
  }
  return loops;
}
