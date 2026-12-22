import type { Box } from "./geometry";

export interface Size {
  width: number;
  height: number;
}
export interface Spot {
  left: number;
  top: number;
}

const GAP = 14;
const EDGE = 8;

/** Lo que dos cajas se pisan, en px². */
export function overlap(a: Box, b: Box): number {
  return (
    Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
    Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  );
}

/**
 * Dónde poner una tarjeta junto a una pieza sin taparla ni salirse del marco. Prueba arriba, abajo, a
 * los lados y las esquinas, y se queda con la primera que no tapa nada; si ninguna cabe (la pieza
 * ocupa casi todo), con la que menos la tapa.
 */
export function placeBeside(piece: Box, card: Size, frame: Size): Spot {
  const right = Math.max(EDGE, frame.width - card.width - EDGE);
  const bottom = Math.max(EDGE, frame.height - card.height - EDGE);
  const fitX = (left: number): number => Math.min(right, Math.max(EDGE, left));
  const fitY = (top: number): number => Math.min(bottom, Math.max(EDGE, top));
  const middleX = (piece.x0 + piece.x1 - card.width) / 2;
  const middleY = (piece.y0 + piece.y1 - card.height) / 2;
  const spots: Spot[] = [
    { left: middleX, top: piece.y0 - card.height - GAP },
    { left: middleX, top: piece.y1 + GAP },
    { left: piece.x1 + GAP, top: middleY },
    { left: piece.x0 - card.width - GAP, top: middleY },
    { left: right, top: bottom },
    { left: EDGE, top: bottom },
    { left: right, top: EDGE },
    { left: EDGE, top: EDGE },
  ].map((spot) => ({ left: fitX(spot.left), top: fitY(spot.top) }));
  let best = spots[0] as Spot;
  let least = Infinity;
  for (const spot of spots) {
    const covered = overlap(piece, {
      x0: spot.left,
      y0: spot.top,
      x1: spot.left + card.width,
      y1: spot.top + card.height,
    });
    if (covered < least - 1) {
      best = spot;
      least = covered;
    }
  }
  return best;
}
