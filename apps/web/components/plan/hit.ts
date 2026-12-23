import { boxOf, distanceTo, type Point } from "./geometry";
import { isFloor, type Piece } from "./pieces";

/** Alrededor de lo delgado (muros, vanos, un pilar) el toque vale a esta distancia, px. */
export const THIN_REACH_PX = 24;
/** Alrededor de lo grande basta con el temblor del dedo. */
const REACH_PX = 10;
/** Bajo este ancho en la pantalla, una pieza es difícil de tocar. */
const THIN_PX = 48;
/** Dos toques más cerca que esto son en el mismo lugar. */
const SAME_SPOT_PX = 18;

/**
 * Piezas bajo un toque, de la que más probablemente quiso tocar a la que menos: primero las que tienen
 * el toque adentro, después las que quedaron cerca; entre ellas, la de más arriba y más chica. Un
 * recinto o un desnivel va siempre al final.
 */
export function hitsAt(pieces: readonly Piece[], at: Point, pxPerMm: number): string[] {
  const found: Array<{ id: string; tier: number; distance: number; rank: number }> = [];
  for (const piece of pieces) {
    if (piece.shapes.length === 0) continue;
    const distance = Math.min(...piece.shapes.map((shape) => distanceTo(at, shape))) * pxPerMm;
    if (isFloor(piece.kind)) {
      if (distance === 0) found.push({ id: piece.id, tier: 2, distance: 0, rank: piece.area });
      continue;
    }
    if (distance > reachOf(piece, pxPerMm)) continue;
    // Lo colgado se ve encima, pero una cenefa grande no puede tapar todo lo que tiene debajo.
    const rank = piece.area * (piece.overhead && piece.kind === "equipment" ? 0.4 : 1);
    found.push({ id: piece.id, tier: distance === 0 ? 0 : 1, distance, rank });
  }
  return found
    .sort((a, b) => a.tier - b.tier || a.distance - b.distance || a.rank - b.rank)
    .map((hit) => hit.id);
}

function reachOf(piece: Piece, pxPerMm: number): number {
  const box = boxOf(piece.shapes.flat());
  // En diagonal la caja engaña: el ancho de verdad de un muro es su área partida por su largo.
  const length = Math.hypot(box.x1 - box.x0, box.y1 - box.y0);
  const width = Math.min(box.x1 - box.x0, box.y1 - box.y0, (piece.area / length) * 1.5);
  return width * pxPerMm < THIN_PX ? THIN_REACH_PX : REACH_PX;
}

export interface Tap {
  at: Point;
  selected: string | null;
}

/**
 * Qué queda elegido después de un toque. Tocar de nuevo en el mismo lugar pasa a lo que está debajo;
 * tocar donde no hay nada suelta lo elegido.
 */
export function selectAt(
  pieces: readonly Piece[],
  at: Point,
  pxPerMm: number,
  last: Tap | null,
): string | null {
  const all = hitsAt(pieces, at, pxPerMm);
  // El recinto está debajo de todo: solo se elige donde no hay nada más.
  const isRoom = (id: string): boolean => isFloor(pieces.find((piece) => piece.id === id)?.kind);
  const inside = all.filter((id) => !isRoom(id));
  const hits = inside.length > 0 ? inside : all;
  const first = hits[0] ?? null;
  if (first === null || last === null || last.selected === null) return first;
  if (Math.hypot(at.x - last.at.x, at.y - last.at.y) * pxPerMm > SAME_SPOT_PX) return first;
  const index = hits.indexOf(last.selected);
  if (index < 0) return first;
  const next = hits[(index + 1) % hits.length] ?? null;
  // Un recinto tocado otra vez se suelta: es lo más parecido a tocar el vacío.
  return next === last.selected && isRoom(last.selected) ? null : next;
}
