import type { Vec2 } from "../types.ts";

/** Safe index into a ring: wraps around. The ring is never empty here. */
export const at = <T>(ring: readonly T[], i: number): T =>
  ring[((i % ring.length) + ring.length) % ring.length] as T;

export const signedArea = (ring: readonly Vec2[]): number =>
  ring.reduce((sum, p, i) => sum + p.x * at(ring, i + 1).y - at(ring, i + 1).x * p.y, 0) / 2;

const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** True when no two sides touch, other than neighbours at their shared corner. */
export function isSimple(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  if (n < 3) return false;
  const onSegment = (a: Vec2, b: Vec2, p: Vec2) =>
    Math.min(a.x, b.x) <= p.x &&
    p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y &&
    p.y <= Math.max(a.y, b.y);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [at(ring, i), at(ring, i + 1), at(ring, j), at(ring, j + 1)];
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

/**
 * The ring after the flagged sides move in by `inset`: each corner is where its two moved sides
 * meet. `null` when a corner has no answer (a moved side in line with one that stays).
 */
export function insetRing(
  ring: readonly Vec2[],
  flagged: readonly boolean[],
  inset: number,
): Vec2[] | null {
  const turn = Math.sign(signedArea(ring));
  const out: Vec2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = at(ring, i);
    const side = (k: number) => {
      const [a, b] = [at(ring, k), at(ring, k + 1)];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
      return { nx: -dy * turn, ny: dx * turn, by: at(flagged, k) ? inset : 0 };
    };
    const [u, v] = [side(i - 1), side(i)];
    const det = u.nx * v.ny - u.ny * v.nx;
    if (Math.abs(det) < 1e-9) {
      if (u.by !== v.by) return null;
      out.push({ x: p.x + u.nx * u.by, y: p.y + u.ny * u.by });
    } else {
      out.push({
        x: p.x + (u.by * v.ny - v.by * u.ny) / det,
        y: p.y + (u.nx * v.by - v.nx * u.by) / det,
      });
    }
  }
  return out;
}

/** Worked edge from the bottom up: how far in the side is at each height over the bottom. */
export function bevelSteps(
  size: number,
  kind: "chamfer" | "round",
): { inset: number; h: number }[] {
  if (kind === "chamfer") {
    return [
      { inset: size, h: 0 },
      { inset: 0, h: size },
    ];
  }
  const pieces = 8;
  return Array.from({ length: pieces + 1 }, (_, i) => {
    const angle = (Math.PI / 2) * (i / pieces);
    return { inset: size * (1 - Math.sin(angle)), h: size * (1 - Math.cos(angle)) };
  });
}

/** Sides of a round piece. Its volume is 0.07 % under the true circle. */
export const TUBE_SIDES = 96;
