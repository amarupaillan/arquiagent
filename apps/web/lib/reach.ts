/**
 * A cuánto de una pieza vale un toque, en px de pantalla. Es lo mismo para el mouse, el dedo
 * (`components/plan/hit.ts`) y el lápiz (`lib/ink/recognise.ts`).
 */

/** Alrededor de lo delgado (muros, vanos, un pilar). */
export const THIN_REACH_PX = 24;
/** Alrededor de lo grande basta con el temblor del dedo. */
const REACH_PX = 10;
/** Bajo este ancho en la pantalla, una pieza es difícil de tocar. */
const THIN_PX = 48;

/**
 * `box` es la caja de la pieza y `area` su superficie, en las mismas unidades; `pxPerUnit` las pasa a
 * px de pantalla.
 */
export function reachPx(
  box: { x0: number; y0: number; x1: number; y1: number },
  area: number,
  pxPerUnit: number,
): number {
  // En diagonal la caja engaña: el ancho de verdad de un muro es su área partida por su largo.
  const length = Math.hypot(box.x1 - box.x0, box.y1 - box.y0);
  const width = Math.min(box.x1 - box.x0, box.y1 - box.y0, (area / length) * 1.5);
  return width * pxPerUnit < THIN_PX ? THIN_REACH_PX : REACH_PX;
}
