import type { Equipment, Pt, Wall } from "@arquiagent/ops-schema";

/** Tolerancia para comparar longitudes en mm (evita errores de coma flotante). */
export const EPS = 1e-6;

export type Point = { readonly x: number; readonly y: number };

export const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
export const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
export const scale = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Point, q: Point): number => p.x * q.x + p.y * q.y;
export const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
export const length = (p: Point): number => Math.hypot(p.x, p.y);
export const dist = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);
export const copyPt = (p: Pt): Pt => ({ x: p.x, y: p.y });

export function unit(p: Point): Point {
  const l = length(p);
  return l < EPS ? { x: 0, y: 0 } : { x: p.x / l, y: p.y / l };
}

/** Normal izquierda de un vector (rotación de 90° en sentido antihorario). */
export const leftNormal = (u: Point): Point => ({ x: -u.y, y: u.x });

export function wallLength(wall: Pick<Wall, "a" | "b">): number {
  return dist(wall.a, wall.b);
}

/** Polígono de un muro: rectángulo del eje engrosado. Orden antihorario en mm. */
export function wallPolygon(wall: Pick<Wall, "a" | "b" | "thickness">): Point[] {
  const n = scale(leftNormal(unit(sub(wall.b, wall.a))), wall.thickness / 2);
  return [add(wall.a, n), add(wall.b, n), sub(wall.b, n), sub(wall.a, n)];
}

/** Rectángulo de un tramo de muro entre `s0` y `s1` medidos desde `a`. */
export function wallSpanPolygon(
  wall: Pick<Wall, "a" | "b" | "thickness">,
  s0: number,
  s1: number,
): Point[] {
  const u = unit(sub(wall.b, wall.a));
  const n = scale(leftNormal(u), wall.thickness / 2);
  const p0 = add(wall.a, scale(u, s0));
  const p1 = add(wall.a, scale(u, s1));
  return [add(p0, n), add(p1, n), sub(p1, n), sub(p0, n)];
}

/** Rectángulo de un equipo: `position` es el centro del footprint. */
export function equipmentPolygon(
  equipment: Pick<Equipment, "position" | "footprint" | "rotation">,
): Point[] {
  const theta = (equipment.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const hw = equipment.footprint.w / 2;
  const hd = equipment.footprint.d / 2;
  const corners: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return corners.map(([x, y]) => ({
    x: equipment.position.x + x * cos - y * sin,
    y: equipment.position.y + x * sin + y * cos,
  }));
}

/**
 * ¿Se superponen dos polígonos convexos con área de penetración? Separación
 * por ejes (SAT). Tocarse por un borde no cuenta como superposición.
 */
export function convexOverlap(p: readonly Point[], q: readonly Point[]): boolean {
  for (const poly of [p, q]) {
    for (let i = 0; i < poly.length; i += 1) {
      const from = poly[i];
      const to = poly[(i + 1) % poly.length];
      if (from === undefined || to === undefined) continue;
      const axis = leftNormal(unit(sub(to, from)));
      const [pMin, pMax] = project(p, axis);
      const [qMin, qMax] = project(q, axis);
      if (Math.min(pMax, qMax) - Math.max(pMin, qMin) <= EPS) {
        return false;
      }
    }
  }
  return true;
}

/** ¿Está `inner` completo dentro de `outer`? Los dos son convexos; apoyarse en un borde cuenta. */
export function convexContains(
  outer: readonly Point[],
  inner: readonly Point[],
  toleranceMm = 1,
): boolean {
  const turn = Math.sign(signedArea(outer));
  return outer.every((from, index) => {
    const to = outer[(index + 1) % outer.length] as Point;
    const edge = unit(sub(to, from));
    return inner.every((p) => cross(edge, sub(p, from)) * turn >= -toleranceMm);
  });
}

function project(poly: readonly Point[], axis: Point): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of poly) {
    const value = dot(point, axis);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

/**
 * Distancia mínima entre dos polígonos convexos disjuntos (0 si se superponen).
 * Para polígonos disjuntos el mínimo se alcanza entre un vértice y una arista.
 */
export function convexDistance(p: readonly Point[], q: readonly Point[]): number {
  if (convexOverlap(p, q)) return 0;
  let best = Number.POSITIVE_INFINITY;
  for (const [points, edges] of [
    [p, q],
    [q, p],
  ] as const) {
    for (const point of points) {
      for (let i = 0; i < edges.length; i += 1) {
        const a = edges[i];
        const b = edges[(i + 1) % edges.length];
        if (a === undefined || b === undefined) continue;
        best = Math.min(best, pointSegmentDistance(point, a, b));
      }
    }
  }
  return best;
}

export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const ab = sub(b, a);
  const lengthSq = dot(ab, ab);
  if (lengthSq < EPS * EPS) return dist(p, a);
  const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / lengthSq));
  return dist(p, add(a, scale(ab, t)));
}

/** Área con signo (positiva si el polígono va en sentido antihorario). */
export function signedArea(poly: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (p === undefined || q === undefined) continue;
    twice += cross(p, q);
  }
  return twice / 2;
}
