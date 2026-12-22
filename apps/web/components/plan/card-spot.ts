import type { Box, Point } from "./geometry";

/** Un rectángulo en la pantalla, medido desde la esquina de la maqueta. */
export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Medio dedo, en píxeles: lo que la tarjeta no debe tapar. */
const FINGER_PX = 28;

/** Una pieza que ocupa más que esto de la maqueta no deja lugar al lado. */
const ROOM_BESIDE = 0.5;

/**
 * Junto a qué va la tarjeta: la pieza completa, para no taparla, o el dedo si no se sabe dónde está
 * o es tan grande (un muro de cerca, el piso) que al lado no cabe nada.
 */
export function cardSpot(
  seen: ScreenRect | null | undefined,
  finger: Point | null,
  frame: { width: number; height: number },
): Box {
  if (
    seen &&
    seen.width <= frame.width * ROOM_BESIDE &&
    seen.height <= frame.height * ROOM_BESIDE
  ) {
    return {
      x0: seen.left,
      y0: seen.top,
      x1: seen.left + seen.width,
      y1: seen.top + seen.height,
    };
  }
  const at = finger ?? { x: frame.width / 2, y: frame.height / 2 };
  return {
    x0: at.x - FINGER_PX,
    y0: at.y - FINGER_PX,
    x1: at.x + FINGER_PX,
    y1: at.y + FINGER_PX,
  };
}
