import { boxOf, inside, type Point } from "../geometry";

/** Lugares por lado en que se prueba: alcanza para un hueco del porte de un equipo. */
const TRIES = 16;

/** Puntos de un recinto, del medio hacia afuera. Sirve también para uno en L, con el medio afuera. */
export function middleOut(polygon: readonly Point[]): Point[] {
  if (polygon.length === 0) return [];
  const box = boxOf(polygon);
  const middle = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const away = (p: Point): number => Math.hypot(p.x - middle.x, p.y - middle.y);
  const points: Point[] = [middle];
  for (let i = 1; i < TRIES; i += 1) {
    for (let j = 1; j < TRIES; j += 1) {
      points.push({
        x: Math.round(box.x0 + ((box.x1 - box.x0) * i) / TRIES),
        y: Math.round(box.y0 + ((box.y1 - box.y0) * j) / TRIES),
      });
    }
  }
  return points.filter((p) => inside(p, polygon)).sort((a, b) => away(a) - away(b));
}
