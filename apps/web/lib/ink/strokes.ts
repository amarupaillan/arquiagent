import { dist, lerp, pointToSegment, type Pt, segmentDistance } from "./geometry";

/** Un punto de tinta, ya en milímetros del plano. `p`: presión de 0 a 1. `t`: ms. */
export interface InkPoint extends Pt {
  readonly p: number;
  readonly t: number;
}

export type InkPointer = "pen" | "mouse" | "touch";

/** Un trazo tal como salió de la mano: nunca se corrige, lo derivado se calcula aparte. */
export interface Stroke {
  readonly id: string;
  readonly points: readonly InkPoint[];
  readonly pointer: InkPointer;
}

export interface Bounds {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

// ---------- Pantalla y plano ----------

/** La parte de `DOMMatrix` que se usa: plano → pantalla, como la entrega `getScreenCTM()`. */
export interface Matrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export const planToScreen = (m: Matrix, p: Pt): Pt => ({
  x: m.a * p.x + m.c * p.y + m.e,
  y: m.b * p.x + m.d * p.y + m.f,
});

/** null: el plano no se está viendo (ancho cero) y no hay cómo volver. */
export function invert(m: Matrix): Matrix | null {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export function screenToPlan(m: Matrix, p: Pt): Pt {
  const back = invert(m);
  return back ? planToScreen(back, p) : { x: Number.NaN, y: Number.NaN };
}

/** Cuántos px mide un milímetro del plano: el zoom. */
export const pxPerMm = (m: Matrix): number => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));

/**
 * El pulso se mide en la pantalla, no en la obra: 10 px son 10 cm con el plano entero a la vista y
 * 2 cm de cerca. Toda tolerancia de la tinta se escribe en px y se pasa a mm con esto.
 */
export const mmFor = (px: number, scalePxPerMm: number): number => px / scalePxPerMm;

// ---------- Forma ----------

export function boundsOf(strokes: readonly Pick<Stroke, "points">[]): Bounds {
  const box = { min_x: Infinity, min_y: Infinity, max_x: -Infinity, max_y: -Infinity };
  for (const { points } of strokes) {
    for (const p of points) {
      box.min_x = Math.min(box.min_x, p.x);
      box.min_y = Math.min(box.min_y, p.y);
      box.max_x = Math.max(box.max_x, p.x);
      box.max_y = Math.max(box.max_y, p.y);
    }
  }
  return box;
}

/** Distancia entre dos cajas: 0 si se tocan. */
export function boundsGap(a: Bounds, b: Bounds): number {
  return Math.hypot(
    Math.max(0, a.min_x - b.max_x, b.min_x - a.max_x),
    Math.max(0, a.min_y - b.max_y, b.min_y - a.max_y),
  );
}

export const pathLength = (points: readonly Pt[]): number =>
  points.reduce((sum, p, index) => sum + (index === 0 ? 0 : dist(points[index - 1] as Pt, p)), 0);

const SIMPLIFY_CHUNK = 512;

/**
 * Douglas–Peucker sin recursión y por tramos: un garabato larguísimo no puede agotar la pila ni
 * congelar la pantalla (sin tramos, el costo crece con el cuadrado de los puntos).
 */
export function simplify<T extends Pt>(points: readonly T[], toleranceMm: number): T[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  const pending: Array<[number, number]> = [];
  for (let from = 0; from < points.length - 1; from += SIMPLIFY_CHUNK) {
    const to = Math.min(points.length - 1, from + SIMPLIFY_CHUNK);
    keep[from] = keep[to] = 1;
    pending.push([from, to]);
  }
  for (let span = pending.pop(); span; span = pending.pop()) {
    const [from, to] = span;
    let far = -1;
    let worst = toleranceMm;
    for (let i = from + 1; i < to; i += 1) {
      const off = pointToSegment(points[i] as T, points[from] as T, points[to] as T);
      if (off > worst) {
        worst = off;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    pending.push([from, far], [far, to]);
  }
  return points.filter((_, index) => keep[index] === 1);
}

/** Puntos a distancias iguales: una mano lenta deja muchos juntos y no deben pesar más. */
export function resample(points: readonly Pt[], stepMm: number): Pt[] {
  const first = points[0];
  if (!first) return [];
  const total = pathLength(points);
  const count = Math.min(4000, Math.max(1, Math.round(total / stepMm)));
  if (total === 0) return [first];
  const step = total / count;
  const result: Pt[] = [{ x: first.x, y: first.y }];
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as Pt;
    const b = points[i] as Pt;
    const size = dist(a, b);
    while (result.length < count && walked + size >= step * result.length) {
      result.push(lerp(a, b, (step * result.length - walked) / size));
    }
    walked += size;
  }
  const last = points[points.length - 1] as Pt;
  result.push({ x: last.x, y: last.y });
  return result;
}

/** Promedio móvil: quita el temblor. Los extremos no se mueven. */
export function smooth(points: readonly Pt[], reach: number): Pt[] {
  return points.map((p, index) => {
    const span = Math.min(reach, index, points.length - 1 - index);
    if (span === 0) return p;
    let x = 0;
    let y = 0;
    for (let i = index - span; i <= index + span; i += 1) {
      x += (points[i] as Pt).x;
      y += (points[i] as Pt).y;
    }
    return { x: x / (2 * span + 1), y: y / (2 * span + 1) };
  });
}

// ---------- Trazos que van juntos ----------

/** Pausa que separa una marca de la siguiente. */
export const GROUP_GAP_MS = 900;
/** Dos trazos a menos de esto en la pantalla pueden ser la misma marca. */
export const GROUP_NEAR_PX = 36;

const startOf = (stroke: Stroke): number => stroke.points[0]?.t ?? 0;
const endOf = (stroke: Stroke): number => stroke.points.at(-1)?.t ?? 0;

export function strokeGap(a: readonly Pt[], b: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < Math.max(1, a.length - 1); i += 1) {
    for (let j = 0; j < Math.max(1, b.length - 1); j += 1) {
      const p = a[i] as Pt;
      const q = b[j] as Pt;
      best = Math.min(best, segmentDistance(p, a[i + 1] ?? p, q, b[j + 1] ?? q));
      if (best === 0) return 0;
    }
  }
  return best;
}

/** Junta los trazos cercanos en el tiempo y en la pantalla. Conserva el orden en que se hicieron. */
export function groupStrokes(
  strokes: readonly Stroke[],
  options: { pxPerMm: number; gapMs?: number; nearPx?: number },
): Stroke[][] {
  const near = mmFor(options.nearPx ?? GROUP_NEAR_PX, options.pxPerMm);
  const gapMs = options.gapMs ?? GROUP_GAP_MS;
  const shapes = strokes.map((stroke) => simplify(stroke.points, mmFor(3, options.pxPerMm)));
  const group: number[] = [];
  let sitting = 0;
  strokes.forEach((stroke, index) => {
    const before = strokes[index - 1];
    if (before && startOf(stroke) - endOf(before) > gapMs) sitting = index;
    group[index] = index;
    for (let other = sitting; other < index; other += 1) {
      if (strokeGap(shapes[other] ?? [], shapes[index] ?? []) > near) continue;
      const from = group[index];
      const to = group[other] as number;
      for (let i = sitting; i <= index; i += 1) if (group[i] === from) group[i] = to;
    }
  });
  const result = new Map<number, Stroke[]>();
  strokes.forEach((stroke, index) => {
    const key = group[index] as number;
    result.set(key, [...(result.get(key) ?? []), stroke]);
  });
  return [...result.values()];
}
