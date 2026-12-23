import type { Vec2 } from "@arquiagent/scene-core";

/** Corners in order, either way round. */
export type Polygon = readonly Vec2[];

const area = (p: Polygon): number =>
  p.reduce((sum, a, i) => {
    const b = p[(i + 1) % p.length] ?? a;
    return sum + a.x * b.y - b.x * a.y;
  }, 0) / 2;

/** The part of a convex polygon on one side of the line a-b: +1 its left, -1 its right. */
function half(polygon: Polygon, a: Vec2, b: Vec2, side: 1 | -1): Vec2[] {
  const off = (p: Vec2) => side * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
  return polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length] ?? p;
    const [d, e] = [off(p), off(q)];
    const kept = d >= 0 ? [p] : [];
    if ((d > 0 && e < 0) || (d < 0 && e > 0)) {
      const t = d / (d - e);
      kept.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
    return kept;
  });
}

/** Less than this left bare is rounding, mm². */
const NOTHING = 1;

/** Whether some convex polygons cover another one: takes them away one by one and looks at what is left. */
export function covers(parts: readonly Polygon[], whole: Polygon): boolean {
  let left: Polygon[] = [whole];
  for (const part of parts) {
    const inner = area(part) > 0 ? 1 : -1;
    left = left.flatMap((piece) => {
      const outside: Polygon[] = [];
      let rest: Polygon = piece;
      for (const [i, a] of part.entries()) {
        const b = part[(i + 1) % part.length] ?? a;
        outside.push(half(rest, a, b, inner === 1 ? -1 : 1));
        rest = half(rest, a, b, inner);
      }
      return outside.filter((p) => p.length > 2 && Math.abs(area(p)) > NOTHING);
    });
  }
  return left.length === 0;
}
