import {
  add,
  centroid,
  clamp01,
  convexHull,
  cross,
  dist,
  dot,
  inside,
  pointToSegment,
  polygonArea,
  type Pt,
  scale,
  sub,
  unit,
  vectorAngle,
} from "./geometry";
import { pathLength, resample, smooth, type Stroke } from "./strokes";

/**
 * Qué forma tiene un trazo, sin mirar el plano. Todo se mide en px de pantalla: el temblor de la
 * mano es el mismo con el plano de lejos o de cerca.
 */
export interface Shape {
  stroke: Stroke;
  /** Trazo parejo y sin temblor, en px (mm del plano × zoom). */
  path: Pt[];
  /** El mismo, apenas suavizado: conserva lo chico, como la punta de una flecha. */
  fine: Pt[];
  length: number;
  hull: Pt[];
  /** Diagonal de la caja. */
  size: number;
  line: Line | null;
  loop: Loop | null;
  scribble: Scribble | null;
}

export interface Line {
  a: Pt;
  b: Pt;
  length: number;
  /** De 0 a 1: qué tan recta quedó. */
  straight: number;
  /** Lo más que se aparta de la recta, en px. */
  bow: number;
}

export interface Loop {
  polygon: Pt[];
}

export interface Scribble {
  /** Pasadas de ida y vuelta. */
  passes: number;
}

const STEP_PX = 4;

/** 0 en `bad`, 1 en `good`, y en línea recta entre medio. */
export const grade = (value: number, bad: number, good: number): number =>
  clamp01((value - bad) / (good - bad));

export function shapeOf(stroke: Stroke, pxPerMm: number): Shape {
  const px = stroke.points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => scale(p, pxPerMm));
  const even = resample(px, STEP_PX);
  const path = smooth(even, 3);
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const size =
    path.length === 0
      ? 0
      : Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const length = pathLength(path);
  const hull = convexHull(path);
  const scribble = scribbleOf(path, hull, length, size);
  return {
    stroke,
    path,
    fine: smooth(even, 1),
    length,
    hull,
    size,
    line: lineOf(path),
    scribble,
    loop: scribble ? null : loopOf(path, hull, size),
  };
}

/** Eje principal de unos vectores (mínimos cuadrados). */
function mainAxis(vectors: readonly Pt[]): Pt {
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const v of vectors) {
    xx += v.x * v.x;
    yy += v.y * v.y;
    xy += v.x * v.y;
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/** Recta que mejor pasa por el trazo. null si es muy corto, muy curvo o va y vuelve. */
export function lineOf(path: readonly Pt[]): Line | null {
  const first = path[0];
  const last = path.at(-1);
  if (!first || !last || path.length < 4) return null;
  const middle = centroid(path);
  let u = mainAxis(path.map((p) => sub(p, middle)));
  if (dot(sub(last, first), u) < 0) u = scale(u, -1);
  const reach = path.map((p) => dot(sub(p, middle), u));
  const from = Math.min(...reach.slice(0, Math.ceil(path.length / 4)));
  const to = Math.max(...reach.slice(-Math.ceil(path.length / 4)));
  const length = to - from;
  if (length < 14) return null;
  const walked = reach.reduce(
    (sum, value, i) => sum + Math.abs(value - (reach[i - 1] ?? value)),
    0,
  );
  // Una palabra ligada también es larga y angosta, pero recorre mucho más que su largo.
  if (walked > length * 1.3 + 8 || pathLength(path) > length * 1.35 + 10) return null;
  const off = path.map((p) => Math.abs(cross(u, sub(p, middle)))).sort((p, q) => p - q);
  const worst = off[Math.floor((off.length - 1) * 0.95)] ?? 0;
  const straight = 1 - grade(worst, Math.max(5, length * 0.04), Math.max(12, length * 0.11));
  if (straight <= 0) return null;
  return {
    a: add(middle, scale(u, from)),
    b: add(middle, scale(u, to)),
    length,
    straight,
    bow: worst,
  };
}

/** Giro acumulado, en grados: positivo a favor del reloj. */
export function turning(path: readonly Pt[], stepPx = 10): number {
  const coarse = resample(path, stepPx);
  let total = 0;
  for (let i = 2; i < coarse.length; i += 1) {
    const u = sub(coarse[i - 1] as Pt, coarse[i - 2] as Pt);
    const v = sub(coarse[i] as Pt, coarse[i - 1] as Pt);
    total += Math.sign(cross(u, v)) * vectorAngle(u, v);
  }
  return total;
}

function scribbleOf(
  path: readonly Pt[],
  hull: readonly Pt[],
  length: number,
  size: number,
): Scribble | null {
  if (size < 16 || length < size * 2.6) return null;
  const steps = path.slice(1).map((p, i) => sub(p, path[i] as Pt));
  const u = mainAxis(steps);
  const reach = path.map((p) => dot(p, u));
  const extent = Math.max(...reach) - Math.min(...reach);
  // Pasadas: cada vez que el trazo recorre buena parte del ancho antes de devolverse.
  const enough = extent * 0.45;
  let passes = 0;
  let heading = 0;
  let turn = reach[0] ?? 0;
  for (const value of reach) {
    if (heading !== 0 && (value - turn) * heading > 0) turn = value;
    if (Math.abs(value - turn) < enough) continue;
    heading = Math.sign(value - turn);
    turn = value;
    passes += 1;
  }
  if (passes < 4) return null;
  // Un círculo repasado también va y vuelve, pero deja vacío el centro.
  const middle = centroid(hull);
  const core = hull.map((p) => add(middle, scale(sub(p, middle), 0.55)));
  const filled = path.filter((p) => inside(p, core)).length / path.length;
  return filled >= 0.15 ? { passes } : null;
}

/** Vuelta cerrada, o casi. null: no lo es. */
export function loopOf(path: readonly Pt[], hull: readonly Pt[], size: number): Loop | null {
  if (size < 18 || path.length < 8) return null;
  const turn = Math.abs(turning(path, Math.max(8, size / 10)));
  if (turn > 540) return { polygon: [...hull] };
  if (turn < 240) return null;
  // Se cierra donde el final pasa más cerca del comienzo, aunque se pase o le falte un poco.
  const span = Math.ceil(path.length * 0.22);
  let best = { gap: Infinity, from: 0, to: path.length - 1 };
  for (let i = 0; i < span; i += 1) {
    for (let j = path.length - span; j < path.length; j += 1) {
      const gap = dist(path[i] as Pt, path[j] as Pt);
      if (gap < best.gap) best = { gap, from: i, to: j };
    }
  }
  if (best.gap > Math.max(16, size * 0.22)) return null;
  const polygon = path.slice(best.from, best.to + 1);
  const around = pathLength(polygon) + best.gap;
  const round = (4 * Math.PI * Math.abs(polygonArea(polygon))) / (around * around);
  return round >= 0.22 ? { polygon } : null;
}

/** Caja recta, si la tinta la recorre entera: los cuatro lados y las cuatro esquinas. */
export function boxOf(paths: ReadonlyArray<readonly Pt[]>): { min: Pt; max: Pt } | null {
  const all = paths.flat();
  if (all.length < 8) return null;
  // Cada lado se ubica por la mediana de los puntos que lo dibujan, no por el que más se salió.
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const outer = {
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y0: Math.min(...ys),
    y1: Math.max(...ys),
  };
  const w = outer.x1 - outer.x0;
  const h = outer.y1 - outer.y0;
  if (Math.min(w, h) < 20) return null;
  const band = Math.max(10, Math.min(w, h) * 0.14);
  const side = (values: number[], fallback: number): number => {
    const sorted = values.sort((p, q) => p - q);
    return sorted[Math.floor(sorted.length / 2)] ?? fallback;
  };
  const midX = all.filter((p) => p.x > outer.x0 + w * 0.2 && p.x < outer.x1 - w * 0.2);
  const midY = all.filter((p) => p.y > outer.y0 + h * 0.2 && p.y < outer.y1 - h * 0.2);
  const box = {
    x0: side(
      midY.map((p) => p.x).filter((x) => x < outer.x0 + band),
      outer.x0,
    ),
    x1: side(
      midY.map((p) => p.x).filter((x) => x > outer.x1 - band),
      outer.x1,
    ),
    y0: side(
      midX.map((p) => p.y).filter((y) => y < outer.y0 + band),
      outer.y0,
    ),
    y1: side(
      midX.map((p) => p.y).filter((y) => y > outer.y1 - band),
      outer.y1,
    ),
  };
  const off = (p: Pt): number => {
    const dx = Math.max(box.x0 - p.x, p.x - box.x1);
    const dy = Math.max(box.y0 - p.y, p.y - box.y1);
    return dx > 0 || dy > 0 ? Math.hypot(Math.max(0, dx), Math.max(0, dy)) : Math.min(-dx, -dy);
  };
  const stray = all.filter((p) => off(p) > band).length / all.length;
  if (stray > 0.04) return null;
  const corners = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ].map(([x = 0, y = 0]) => ({ x, y }));
  const reach = Math.max(12, Math.min(w, h) * 0.13);
  if (!corners.every((c) => all.some((p) => dist(p, c) <= reach))) return null;
  // Los lados tienen que estar dibujados: dos rayas paralelas también tocan las cuatro esquinas.
  const covered = corners.every((c, index) => {
    const d = corners[(index + 1) % 4] as Pt;
    return [0.25, 0.5, 0.75].every((t) => {
      const at = add(c, scale(sub(d, c), t));
      return all.some((p) => dist(p, at) <= Math.max(14, dist(c, d) * 0.14));
    });
  });
  return covered ? { min: { x: box.x0, y: box.y0 }, max: { x: box.x1, y: box.y1 } } : null;
}

// ---------- Flechas ----------

export interface Arrow {
  /** Desde la cola hasta la punta. */
  shaft: Pt[];
  tail: Pt;
  tip: Pt;
  /** De 0 a 1: qué tan clara está la punta. */
  head: number;
}

/**
 * ¿Estos puntos forman la punta de una flecha que llega a `tip` con dirección `u`? Son dos brazos
 * que salen hacia atrás, uno a cada lado del astil. Con un solo brazo queda en duda.
 */
function headScore(points: readonly Pt[], tip: Pt, u: Pt, shaftLength: number): number {
  const arms = points
    .map((p) => sub(p, tip))
    .map((v) => ({ v, out: Math.hypot(v.x, v.y) }))
    .filter((arm) => arm.out > 0);
  const reach = Math.max(0, ...arms.map((arm) => arm.out));
  if (reach < 10 || reach > Math.max(34, Math.min(90, shaftLength * 0.75))) return 0;
  // Ángulo de cada punto respecto de la vuelta del astil, con signo según el lado.
  const back = scale(u, -1);
  const far = arms
    .filter((arm) => arm.out >= reach * 0.62 && arm.out >= 8)
    .map((arm) => Math.sign(cross(back, arm.v)) * vectorAngle(back, arm.v));
  const low = Math.min(...far);
  const high = Math.max(...far);
  // De lado es una T; hacia adelante, una Y.
  const swept = 1 - grade(Math.max(-low, high), 62, 85);
  const outside = Math.max(0, low, -high);
  // Algo chico pegado a la punta, aunque salga aplastado, alcanza para preguntar.
  return swept * Math.max(0.3, grade(high - low, 14, 34) * (1 - grade(outside, 8, 26)));
}

/** Centro del círculo que mejor pasa por los puntos. null: están en una recta. */
export function circleCenter(points: readonly Pt[]): Pt | null {
  const middle = centroid(points);
  let [xx, xy, yy, xr, yr] = [0, 0, 0, 0, 0];
  for (const point of points) {
    const { x, y } = sub(point, middle);
    const r = x * x + y * y;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xr += x * r;
    yr += y * r;
  }
  const det = 2 * (xx * yy - xy * xy);
  if (Math.abs(det) < 1e-5 * (xx + yy) ** 2) return null;
  return add(middle, { x: (xr * yy - yr * xy) / det, y: (yr * xx - xr * xy) / det });
}

/**
 * Cuánto da la vuelta alrededor de su propio círculo, en grados y con signo. Una recta temblorosa da
 * casi cero, y por eso sirve mejor que sumar los giros del trazo.
 */
export function sweep(path: readonly Pt[]): number {
  const middle = circleCenter(path);
  if (!middle) return 0;
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    const u = sub(path[i - 1] as Pt, middle);
    const v = sub(path[i] as Pt, middle);
    total += Math.sign(cross(u, v)) * vectorAngle(u, v);
  }
  return total;
}

/** Dirección con que el trazo llega a su final. */
function arrival(path: readonly Pt[], span: number): Pt {
  const tip = path.at(-1) as Pt;
  let i = path.length - 1;
  while (i > 0 && dist(path[i] as Pt, tip) < span) i -= 1;
  return unit(sub(tip, path[i] as Pt));
}

/** Hueco que puede quedar entre el astil y su punta. */
const HEAD_NEAR_PX = 26;

/** Cuánto mirar hacia atrás para saber la dirección: harto en una recta, poco en una curva. */
const arrivalSpan = (path: readonly Pt[], length: number): number =>
  Math.abs(sweep(path)) < 50 ? Math.min(90, length * 0.6) : Math.min(36, length * 0.3);

/** ¿Son uno o dos tramos rectos? Una letra tiene curvas o más quiebres. */
function isVee(path: readonly Pt[]): boolean {
  const first = path[0] as Pt;
  const last = path.at(-1) as Pt;
  const chord = unit(sub(last, first));
  const bend = path.reduce((best, p) =>
    Math.abs(cross(chord, sub(p, first))) > Math.abs(cross(chord, sub(best, first))) ? p : best,
  );
  const off = path
    .map((p) => Math.min(pointToSegment(p, first, bend), pointToSegment(p, bend, last)))
    .sort((p, q) => p - q);
  return (off[Math.floor((off.length - 1) * 0.9)] ?? 0) <= 4.5;
}

/**
 * Vértice de una punta dibujada aparte: casi nunca cae justo sobre el final del astil. En una V es
 * el quiebre; en dos rayitas, donde parten.
 */
function apexOf(heads: readonly Shape[], tip: Pt): Pt {
  return centroid(
    heads.map(({ fine }) => {
      const chord = unit(sub(fine.at(-1) as Pt, fine[0] as Pt));
      const off = (p: Pt): number => Math.abs(cross(chord, sub(p, fine[0] as Pt)));
      const bend = fine.reduce((best, p) => (off(p) > off(best) ? p : best));
      if (off(bend) >= 6) return bend;
      return fine.reduce((best, p) => (dist(p, tip) < dist(best, tip) ? p : best));
    }),
  );
}

/** Astil en un trazo y punta en los otros. Con punta a los dos lados no es una orden. */
export function arrowOf(shapes: readonly Shape[]): Arrow | null {
  if (shapes.length === 1) return singleArrow(shapes[0] as Shape);
  if (shapes.length > 3) return null;
  const shaft = shapes.reduce((best, shape) => (shape.length > best.length ? shape : best));
  if (shaft.scribble || shaft.loop || shaft.size < 30) return null;
  const heads = shapes.filter((shape) => shape !== shaft);
  if (heads.some((head) => head.length > shaft.length * 1.1 || head.scribble)) {
    return null;
  }
  // Una punta es una V o dos rayitas. Una palabra al final de una línea guía recorre mucho más.
  const plain = heads.length === 1 ? 2.1 : 1.6;
  if (heads.some((head) => head.length > head.size * plain + 6 || !isVee(head.fine))) return null;
  const points = heads.flatMap((head) => head.fine);
  const ends = [shaft.path, [...shaft.path].reverse()].map((path) => {
    const tip = path.at(-1) as Pt;
    // Cada trazo de la punta tiene que tocar la punta.
    const near = heads.every((head) => head.fine.some((p) => dist(p, tip) <= HEAD_NEAR_PX));
    const span = arrivalSpan(path, shaft.length);
    return {
      path,
      tip,
      score: near ? headScore(points, apexOf(heads, tip), arrival(path, span), shaft.length) : 0,
    };
  });
  const [forward, backward] = ends as [(typeof ends)[number], (typeof ends)[number]];
  const best = forward.score >= backward.score ? forward : backward;
  if (best.score < 0.2) return null;
  return { shaft: best.path, tail: best.path[0] as Pt, tip: best.tip, head: best.score };
}

/** Flecha sin levantar el lápiz: el astil llega a la punta, y ahí el trazo se devuelve. */
function singleArrow(shape: Shape): Arrow | null {
  const path = shape.fine;
  if (shape.scribble || shape.size < 34 || path.length < 14) return null;
  const reach = 4;
  for (let i = Math.ceil(path.length * 0.35); i < path.length - 3; i += 1) {
    const before = sub(path[i] as Pt, path[Math.max(0, i - reach)] as Pt);
    const after = sub(path[Math.min(path.length - 1, i + reach)] as Pt, path[i] as Pt);
    if (vectorAngle(before, after) < 80) continue;
    // La esquina es el punto donde más se dobla, un poco más adelante.
    let tipAt = i;
    let bend = 0;
    for (let j = i; j < Math.min(path.length - 2, i + 6); j += 1) {
      const turn = vectorAngle(
        sub(path[j] as Pt, path[Math.max(0, j - reach)] as Pt),
        sub(path[Math.min(path.length - 1, j + reach)] as Pt, path[j] as Pt),
      );
      if (turn > bend) [bend, tipAt] = [turn, j];
    }
    const shaft = path.slice(0, tipAt + 1);
    const tip = path[tipAt] as Pt;
    const length = pathLength(shaft);
    const clean = shaft.slice(0, Math.max(2, shaft.length - 1));
    const u = arrival(clean, arrivalSpan(clean, length));
    const score = headScore(path.slice(tipAt), tip, u, length);
    // Con la punta aplastada se lee mejor como línea, que también mueve la pieza.
    if (score >= (shape.line ? 0.45 : 0.2)) return { shaft, tail: path[0] as Pt, tip, head: score };
    i = tipAt + 1;
  }
  return null;
}
