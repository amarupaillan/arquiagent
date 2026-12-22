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

/** ¿Está el punto dentro del polígono? Puede ser cóncavo. Sobre el borde cuenta como dentro. */
export function pointInPolygon(p: Point, poly: readonly Point[], edgeMm = 1e-3): boolean {
  let inside = false;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i] as Point;
    const b = poly[(i + 1) % poly.length] as Point;
    if (pointSegmentDistance(p, a, b) <= edgeMm) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Centro de área; para un polígono degenerado, el promedio de sus vértices. */
export function centroid(poly: readonly Point[]): Point {
  const area = signedArea(poly);
  const mean = scale(poly.reduce(add, { x: 0, y: 0 }), 1 / Math.max(1, poly.length));
  if (Math.abs(area) < EPS) return mean;
  // Se calcula respecto del promedio para no perder precisión lejos del origen.
  let x = 0;
  let y = 0;
  poly.forEach((from, i) => {
    const p = sub(from, mean);
    const q = sub(poly[(i + 1) % poly.length] as Point, mean);
    const w = cross(p, q);
    x += (p.x + q.x) * w;
    y += (p.y + q.y) * w;
  });
  return add(mean, { x: x / (6 * area), y: y / (6 * area) });
}

/** Coseno y seno de un ángulo en grados, exactos en los múltiplos de 90. */
export function cosSin(deg: number): readonly [number, number] {
  const turn = ((deg % 360) + 360) % 360;
  if (turn === 0) return [1, 0];
  if (turn === 90) return [0, 1];
  if (turn === 180) return [-1, 0];
  if (turn === 270) return [0, -1];
  const angle = (deg * Math.PI) / 180;
  return [Math.cos(angle), Math.sin(angle)];
}

/** Gira un vector `deg` grados: positivo es horario en la pantalla (el eje y va hacia abajo). */
export function rotateVec(v: Point, deg: number): Point {
  const [cos, sin] = cosSin(deg);
  return { x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos };
}

/**
 * Quita el ruido de coma flotante: si el valor está a menos de una millonésima de mm de la grilla
 * de 1/1024 mm, usa la grilla. Así correr algo y devolverlo deja los mismos números.
 */
export function clean(value: number): number {
  const grid = Math.round(value * 1024) / 1024;
  return Math.abs(grid - value) < 1e-6 ? grid + 0 : value;
}
export const cleanPt = (p: Point): Pt => ({ x: clean(p.x), y: clean(p.y) });

/** Ángulo equivalente entre −180 (sin incluirlo) y 180. */
export function normalDeg(deg: number): number {
  const turn = ((deg % 360) + 360) % 360;
  return clean(turn > 180 ? turn - 360 : turn);
}

/** Suma un giro a una rotación guardada, sin salirse de ±360. */
export function addRotation(rotation: number, deg: number): number {
  const sum = clean(rotation + deg);
  return Math.abs(sum) > 360 ? normalDeg(sum) : sum;
}
