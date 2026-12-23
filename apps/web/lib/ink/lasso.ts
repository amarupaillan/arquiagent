import { clipConvex, dist, polygonArea, type Pt } from "./geometry";
import { loopOf } from "./shapes";
import { pathLength, resample, smooth } from "./strokes";

/** Menos que esto es un toque que tembló, px. */
const LEAST_PX = 24;
/** Lo más abierto que puede quedar un lazo, en partes de su tamaño, donde solo puede ser un lazo. */
const OPEN = 0.5;

/**
 * El lazo que se dibujó en la pantalla, en px. Con `sure` tiene que ser una vuelta clara: el mismo
 * movimiento también podría ser arrastrar una pieza. Sin él, donde el lápiz no sirve para otra cosa,
 * basta con que casi se cierre. null: no rodeó nada.
 */
export function lassoOf(points: readonly Pt[], sure: boolean): Pt[] | null {
  const path = smooth(resample(points, 4), 2);
  if (path.length < 8) return null;
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (size < LEAST_PX) return null;
  const clear = loopOf(path, path, size);
  if (clear) return clear.polygon;
  if (sure) return null;
  const gap = dist(path[0] as Pt, path.at(-1) as Pt);
  const around = pathLength(path) + gap;
  const round = (4 * Math.PI * Math.abs(polygonArea(path))) / (around * around);
  return gap <= size * OPEN && round >= 0.12 ? path : null;
}

/** Parte de una figura convexa que quedó dentro del lazo, de 0 a 1. El lazo puede tener entrantes. */
export function enclosed(shape: readonly Pt[], loop: readonly Pt[]): number {
  const whole = Math.abs(polygonArea(shape));
  if (whole < 1e-6) return 0;
  return Math.min(1, Math.abs(polygonArea(clipConvex(loop, shape))) / whole);
}
