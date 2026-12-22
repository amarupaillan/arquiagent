import type { Box } from "./geometry";

export interface Size {
  width: number;
  height: number;
}
export interface Spot {
  left: number;
  top: number;
}

/** Alcanza para la etiqueta con lo que se corrió, que va en el borde de la pieza. */
const GAP = 24;
const EDGE = 8;
const RING = 10;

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
  // El borde de lo elegido se dibuja por fuera: eso tampoco se tapa.
  const around = {
    x0: piece.x0 - RING,
    y0: piece.y0 - RING,
    x1: piece.x1 + RING,
    y1: piece.y1 + RING,
  };
  let best = spots[0] as Spot;
  let least = Infinity;
  for (const spot of spots) {
    const covered = overlap(around, {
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

const TALL: Size = { width: 440, height: 424 };
const LOW: Size = { width: 610, height: 340 };

/**
 * Forma de los teclados. En un iPad horizontal el alto tapaba la pieza que se estaba corriendo: ahí va
 * uno más bajo y ancho, si con eso queda libre.
 */
export function shapeFor(piece: Box, frame: Size): "tall" | "low" {
  const free = ({ width, height }: Size): boolean =>
    width + 2 * EDGE <= frame.width &&
    height + 2 * EDGE <= frame.height &&
    Math.max(
      piece.y0 - height,
      frame.height - piece.y1 - height,
      piece.x0 - width,
      frame.width - piece.x1 - width,
    ) >=
      RING + EDGE;
  return !free(TALL) && free(LOW) ? "low" : "tall";
}
