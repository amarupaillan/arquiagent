import type { Gap, Hold } from "@arquiagent/plan-core";

import type { Box, Point } from "../geometry";

/** De la planta (mm, y altura sobre el piso) a la pantalla (px). null: no se ve. */
export type Project = (p: Point, z: number) => Point | null;

export interface Arrow {
  dir: Point;
  /** Lugar de la pieza que sigue a la mano. */
  grip: Point;
  at: Point;
  /** Hacia dónde apunta en la pantalla, grados desde arriba. */
  turn: number;
}
export interface Ruler {
  gap: Gap;
  a: Point;
  b: Point;
  label: Point;
}
export interface Layout {
  arrows: Arrow[];
  knob: { grip: Point; at: Point } | null;
  rulers: Ruler[];
  center: Point | null;
}

/** Alto y ancho de una manilla: lo que cubre un dedo, px. */
export const HANDLE_PX = 44;
/** Del borde de la pieza al centro de su manilla. */
const AWAY_PX = 34;
/** El número va después de la flecha, nunca encima. */
const CLEAR_PX = AWAY_PX + HANDLE_PX / 2 + 26;
/** Un eje que apunta al ojo no se puede seguir con la mano. */
const FLAT_PX = 3;

/** Lo que ocupan las manillas alrededor de la pieza: ahí no va ninguna tarjeta. */
export const AROUND_PX = AWAY_PX + HANDLE_PX / 2;

const plus = (p: Point, u: Point, k: number): Point => ({ x: p.x + u.x * k, y: p.y + u.y * k });
const between = (a: Point, b: Point): { u: Point; length: number } => {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(x, y);
  return { u: length < 1e-6 ? { x: 0, y: 0 } : { x: x / length, y: y / length }, length };
};

/** Más lejos que esto, la manilla ya no parece de la pieza. */
const FAR_PX = 240;
/**
 * Desde `from` hacia `u`, cuánto hay que alejarse para no quedar encima de la pieza: en 3D el alto de la
 * pieza tapa lo que tiene detrás, y quien la quiere tomar tomaría una flecha.
 */
function clearOf(from: Point, u: Point, body: Box | null): number {
  if (!body) return AWAY_PX;
  const half = HANDLE_PX / 2;
  const out = (k: number): boolean => {
    const p = plus(from, u, k);
    return (
      p.x <= body.x0 - half ||
      p.x >= body.x1 + half ||
      p.y <= body.y0 - half ||
      p.y >= body.y1 + half
    );
  };
  for (let k = AWAY_PX; k <= FAR_PX; k += 6) if (out(k)) return k;
  return AWAY_PX;
}

/**
 * Dónde va cada cosa alrededor de una pieza. Las manillas no cambian de tamaño con el zoom. `body`: lo
 * que la pieza ocupa en la pantalla, si es más que su planta.
 */
export function layoutOf(
  hold: Hold,
  gaps: readonly Gap[],
  project: Project,
  body: Box | null = null,
): Layout {
  const { at, z, sides } = hold;
  const center = project(at, z);
  const arrows = sides.flatMap(({ dir, reach }): Arrow[] => {
    const grip = plus(at, dir, reach);
    const [edge, beyond] = [project(grip, z), project(plus(grip, dir, 200), z)];
    if (!edge || !beyond) return [];
    const { u, length } = between(edge, beyond);
    if (length < FLAT_PX) return [];
    const turn = (Math.atan2(u.y, u.x) * 180) / Math.PI + 90;
    return [{ dir, grip, at: plus(edge, u, clearOf(edge, u, body)), turn }];
  });
  const rulers = gaps.flatMap((gap): Ruler[] => {
    const [a, b] = [project(gap.from, z), project(gap.to, z)];
    if (!a || !b) return [];
    const { u, length } = between(a, b);
    if (length < FLAT_PX) return [];
    return [
      {
        gap,
        a,
        b,
        label: plus(a, u, Math.max(length / 2, clearOf(a, u, body) - AWAY_PX + CLEAR_PX)),
      },
    ];
  });
  return {
    arrows,
    rulers,
    center,
    knob: center && hold.turns ? knobOf(hold, center, project, body) : null,
  };
}

function knobOf(
  { at, z, sides }: Hold,
  center: Point,
  project: Project,
  body: Box | null,
): Layout["knob"] {
  const [right, , front] = sides;
  if (!right || !front) return null;
  const grip = plus(plus(at, right.dir, right.reach), front.dir, front.reach);
  const corner = project(grip, z);
  if (!corner) return null;
  const { u } = between(center, corner);
  return { grip, at: plus(corner, u, clearOf(corner, u, body)) };
}
