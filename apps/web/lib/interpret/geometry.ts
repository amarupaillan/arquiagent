/** Geometría pura en mm (sin IA). Usada por el preclasificador y el ajuste. */
export interface Pt {
  x: number;
  y: number;
}

export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

/** Distancia de un punto al segmento a-b (no a la recta). */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function pathLength(points: readonly Pt[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += dist(points[i - 1]!, points[i]!);
  return total;
}

/**
 * Simplificación Ramer-Douglas-Peucker. `epsilon` en mm. Conserva los extremos.
 * Iterativa (sin recursión profunda).
 */
export function simplifyRdp(points: readonly Pt[], epsilon: number): Pt[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const last = points.length - 1;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[last] = true;
  const stack: Array<[number, number]> = [[0, last]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = distToSegment(points[i]!, points[start]!, points[end]!);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > epsilon) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ ...p }));
}

/** Intersección propia de dos segmentos (no cuenta extremos tocándose). Devuelve el punto o null. */
export function segmentIntersection(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < 1e-9) return null;
  const qp = { x: c.x - a.x, y: c.y - a.y };
  const t = (qp.x * s.y - qp.y * s.x) / denom;
  const u = (qp.x * r.y - qp.y * r.x) / denom;
  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/** Ángulo en grados entre dos direcciones de segmento, en [0, 180]. */
export function undirectedAngleDeg(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const v1 = Math.atan2(b.y - a.y, b.x - a.x);
  const v2 = Math.atan2(d.y - c.y, d.x - c.x);
  let deg = Math.abs((v1 - v2) * (180 / Math.PI)) % 180;
  if (deg > 90) deg = 180 - deg;
  return deg;
}

/** Indica si una polilínea se cruza consigo misma (segmentos no adyacentes). */
export function selfIntersects(points: readonly Pt[]): boolean {
  const n = points.length;
  for (let i = 0; i < n - 1; i += 1) {
    for (let j = i + 2; j < n - 1; j += 1) {
      if (i === 0 && j === n - 2 && dist(points[0]!, points[n - 1]!) < 1e-6) continue;
      if (segmentIntersection(points[i]!, points[i + 1]!, points[j]!, points[j + 1]!)) return true;
    }
  }
  return false;
}
