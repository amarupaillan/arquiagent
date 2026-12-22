/** Geometría plana de la tinta. Milímetros, x a la derecha e y hacia abajo, como el plano. */
export interface Pt {
  readonly x: number;
  readonly y: number;
}

export const add = (p: Pt, q: Pt): Pt => ({ x: p.x + q.x, y: p.y + q.y });
export const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });
export const scale = (p: Pt, k: number): Pt => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Pt, q: Pt): number => p.x * q.x + p.y * q.y;
/** Positivo: `q` está girado a favor del reloj respecto de `p`, visto en pantalla. */
export const cross = (p: Pt, q: Pt): number => p.x * q.y - p.y * q.x;
export const dist = (p: Pt, q: Pt): number => Math.hypot(p.x - q.x, p.y - q.y);
export const lerp = (p: Pt, q: Pt, t: number): Pt => ({
  x: p.x + (q.x - p.x) * t,
  y: p.y + (q.y - p.y) * t,
});
export const unit = (p: Pt): Pt => {
  const length = Math.hypot(p.x, p.y);
  return length < 1e-9 ? { x: 0, y: 0 } : { x: p.x / length, y: p.y / length };
};

const rad = (deg: number): number => (deg * Math.PI) / 180;
const deg = (value: number): number => (value * 180) / Math.PI;

export const direction = (angleDeg: number): Pt => ({
  x: Math.cos(rad(angleDeg)),
  y: Math.sin(rad(angleDeg)),
});
export const angleOf = (v: Pt): number => deg(Math.atan2(v.y, v.x));

/** Ángulo entre dos rectas sin sentido: de 0 a 90. */
export function lineAngle(u: Pt, v: Pt): number {
  return deg(Math.atan2(Math.abs(cross(u, v)), Math.abs(dot(u, v))));
}

/** Ángulo entre dos vectores: de 0 a 180. */
export function vectorAngle(u: Pt, v: Pt): number {
  return deg(Math.atan2(Math.abs(cross(u, v)), dot(u, v)));
}

export function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  return dist(p, lerp(a, b, clamp01(along(p, a, b))));
}

/** Posición de `p` sobre la recta `a`→`b`: 0 en `a`, 1 en `b`. */
export function along(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const size = dot(ab, ab);
  return size < 1e-9 ? 0 : dot(sub(p, a), ab) / size;
}

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Dónde se cruzan dos segmentos, como fracción de cada uno. null: paralelos o no se tocan. */
export function crossing(a: Pt, b: Pt, c: Pt, d: Pt): { s: number; t: number; at: Pt } | null {
  const hit = lineCrossing(a, sub(b, a), c, sub(d, c));
  if (!hit || hit.s < 0 || hit.s > 1 || hit.t < 0 || hit.t > 1) return null;
  return hit;
}

/** Cruce de las rectas `p + s·u` y `q + t·v`. */
export function lineCrossing(p: Pt, u: Pt, q: Pt, v: Pt): { s: number; t: number; at: Pt } | null {
  const turn = cross(u, v);
  if (Math.abs(turn) < 1e-9 * Math.max(1, Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y))) return null;
  const between = sub(q, p);
  const s = cross(between, v) / turn;
  return { s, t: cross(between, u) / turn, at: add(p, scale(u, s)) };
}

export function segmentDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (crossing(a, b, c, d)) return 0;
  return Math.min(
    pointToSegment(a, c, d),
    pointToSegment(b, c, d),
    pointToSegment(c, a, b),
    pointToSegment(d, a, b),
  );
}

/** Rectángulo de un muro, o de un tramo suyo. */
export function bandPolygon(a: Pt, b: Pt, thickness: number): Pt[] {
  const u = unit(sub(b, a));
  const n = scale({ x: -u.y, y: u.x }, thickness / 2);
  return [add(a, n), add(b, n), sub(b, n), sub(a, n)];
}

/** Rectángulo de una pieza por su centro. El giro positivo es horario en pantalla. */
export function boxPolygon(center: Pt, w: number, d: number, rotationDeg: number): Pt[] {
  const u = direction(rotationDeg);
  const v = { x: -u.y, y: u.x };
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i = 0, j = 0]) => add(center, add(scale(u, (i * w) / 2), scale(v, (j * d) / 2))));
}

const edges = (polygon: readonly Pt[]): Array<[Pt, Pt]> =>
  polygon.map((p, index) => [p, polygon[(index + 1) % polygon.length] ?? p]);

/** Área con signo del polígono. */
export const polygonArea = (polygon: readonly Pt[]): number =>
  edges(polygon).reduce((sum, [p, q]) => sum + cross(p, q), 0) / 2;

export function inside(p: Pt, polygon: readonly Pt[]): boolean {
  let result = false;
  for (const [a, b] of edges(polygon)) {
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      result = !result;
    }
  }
  return result;
}

/** Distancia al borde del polígono: negativa por dentro. */
export function signedDistance(p: Pt, polygon: readonly Pt[]): number {
  const border = Math.min(...edges(polygon).map(([a, b]) => pointToSegment(p, a, b)));
  return inside(p, polygon) ? -border : border;
}

/** Parte de `shape` que cae dentro de `window`. Los dos convexos, en cualquier sentido. */
export function clipConvex(shape: readonly Pt[], window: readonly Pt[]): Pt[] {
  const turn = Math.sign(polygonArea(window));
  let result = [...shape];
  for (const [a, b] of edges(window)) {
    const level = (p: Pt): number => cross(sub(b, a), sub(p, a)) * turn;
    const next: Pt[] = [];
    for (const [p, q] of edges(result)) {
      const lp = level(p);
      const lq = level(q);
      if (lp >= 0) next.push(p);
      if (lp * lq < 0) next.push(lerp(p, q, lp / (lp - lq)));
    }
    result = next;
  }
  return result;
}

export const sharedArea = (p: readonly Pt[], q: readonly Pt[]): number =>
  Math.abs(polygonArea(clipConvex(p, q)));

export function convexHull(points: readonly Pt[]): Pt[] {
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const half = (list: readonly Pt[]): Pt[] => {
    const chain: Pt[] = [];
    for (const p of list) {
      while (chain.length >= 2) {
        const a = chain[chain.length - 2] as Pt;
        const b = chain[chain.length - 1] as Pt;
        if (cross(sub(b, a), sub(p, a)) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return sorted.length < 3 ? sorted : [...half(sorted), ...half(sorted.reverse())];
}

export const centroid = (points: readonly Pt[]): Pt =>
  scale(
    points.reduce((sum, p) => add(sum, p), { x: 0, y: 0 }),
    1 / Math.max(1, points.length),
  );

/** Centro de la superficie. Es el de una cenefa en L; el promedio de sus esquinas cae en otra parte. */
export function areaCenter(polygon: readonly Pt[]): Pt {
  const mean = centroid(polygon);
  let doubled = 0;
  let sum: Pt = { x: 0, y: 0 };
  polygon.forEach((from, i) => {
    const p = sub(from, mean);
    const q = sub(polygon[(i + 1) % polygon.length] as Pt, mean);
    const w = cross(p, q);
    doubled += w;
    sum = add(sum, scale(add(p, q), w));
  });
  return Math.abs(doubled) < 1e-6 ? mean : add(mean, scale(sum, 1 / (3 * doubled)));
}
