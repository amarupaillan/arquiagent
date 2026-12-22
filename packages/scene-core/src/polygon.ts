import type { Vec2 } from "./types.ts";

/** Below this distance (mm) two points are the same point. */
export const NEAR = 1e-4;

export const area2 = (poly: readonly Vec2[]): number => {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i] as Vec2;
    const q = poly[(i + 1) % poly.length] as Vec2;
    sum += p.x * q.y - q.x * p.y;
  }
  return sum;
};

export const polygonArea = (poly: readonly Vec2[]): number => Math.abs(area2(poly)) / 2;

export const distance = (p: Vec2, q: Vec2): number => Math.hypot(p.x - q.x, p.y - q.y);

/** Distance from a point to a segment, mm. */
export function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export function insidePolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i] as Vec2;
    const b = poly[j] as Vec2;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Drops repeated points and points in the middle of a straight side. */
export function cleanPolygon(poly: readonly Vec2[]): Vec2[] {
  let points = poly.filter((p, i) => distance(p, poly[(i + 1) % poly.length] as Vec2) > 0.5);
  for (;;) {
    const next = points.filter((p, i) => {
      const a = points[(i - 1 + points.length) % points.length] as Vec2;
      const b = points[(i + 1) % points.length] as Vec2;
      return Math.abs(area2([a, p, b])) / Math.max(1, distance(a, b)) > 0.05;
    });
    if (next.length === points.length || next.length < 3) return next.length < 3 ? points : next;
    points = next;
  }
}

/** Where the line through `p` along `d` meets the line through `q` along `e`. */
export function meetLines(p: Vec2, d: Vec2, q: Vec2, e: Vec2): Vec2 | undefined {
  const det = d.x * e.y - d.y * e.x;
  if (Math.abs(det) < 1e-9 * Math.hypot(d.x, d.y) * Math.hypot(e.x, e.y)) return undefined;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

/**
 * Ear clipping of a simple polygon that turns the positive way. Returns index triples. Points that
 * lie on a side are kept, so the cap shares every vertex with the walls of the prism.
 */
export function triangulate(poly: readonly Vec2[]): [number, number, number][] {
  const ring = poly.map((_, i) => i);
  const out: [number, number, number][] = [];
  const at = (i: number): Vec2 => poly[i] as Vec2;
  const cross = (a: Vec2, b: Vec2, c: Vec2): number =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  while (ring.length > 3) {
    let best = -1;
    let bestScore = 0;
    for (let k = 0; k < ring.length; k += 1) {
      const ia = ring[(k - 1 + ring.length) % ring.length] as number;
      const ib = ring[k] as number;
      const ic = ring[(k + 1) % ring.length] as number;
      const [a, b, c] = [at(ia), at(ib), at(ic)];
      const size = cross(a, b, c);
      if (size <= 1e-6) continue;
      const blocked = ring.some((i) => {
        if (i === ia || i === ib || i === ic) return false;
        const p = at(i);
        return cross(a, b, p) >= -1e-6 && cross(b, c, p) >= -1e-6 && cross(c, a, p) >= -1e-6;
      });
      if (blocked) continue;
      // The fattest ear first: avoids needles.
      const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
      const score = size / (longest * longest);
      if (score > bestScore) {
        best = k;
        bestScore = score;
      }
    }
    if (best < 0) throw new Error("the outline crosses itself");
    out.push([
      ring[(best - 1 + ring.length) % ring.length] as number,
      ring[best] as number,
      ring[(best + 1) % ring.length] as number,
    ]);
    ring.splice(best, 1);
  }
  out.push([ring[0] as number, ring[1] as number, ring[2] as number]);
  return out;
}

/** True when no two sides touch, other than neighbours at their shared corner. */
export function isSimple(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  if (n < 3) return false;
  const at = (i: number): Vec2 => ring[i % n] as Vec2;
  const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const onSegment = (a: Vec2, b: Vec2, p: Vec2) =>
    Math.min(a.x, b.x) <= p.x &&
    p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y &&
    p.y <= Math.max(a.y, b.y);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [at(i), at(i + 1), at(j), at(j + 1)];
      const [abc, abd, cda, cdb] = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
      if (abc * abd < 0 && cda * cdb < 0) return false;
      if (abc === 0 && onSegment(a, b, c)) return false;
      if (abd === 0 && onSegment(a, b, d)) return false;
      if (cda === 0 && onSegment(c, d, a)) return false;
      if (cdb === 0 && onSegment(c, d, b)) return false;
    }
  }
  return true;
}
