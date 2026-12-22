import type { Direction, PlanDoc, View } from "@arquiagent/plan-contract";

import type { Mention } from "./phrase.ts";
import { nearestPoint, onScreen, type Piece } from "./pieces.ts";
import { plain } from "./quantities.ts";
import type { PieceType, Selected } from "./types.ts";

export interface Scene {
  doc: PlanDoc;
  view: View;
  selected: readonly Selected[];
}

const FAR_APART_MM = 100;
const ROOMS: ReadonlySet<PieceType> = new Set(["space", "ceiling", "note"]);

/**
 * Deja solo las piezas a las que de verdad puede referirse un nombre: por el lado que dijo, por si es
 * nueva, por "la otra" y, si sigue habiendo varias, por lo seleccionado. Más de una: hay que preguntar.
 */
export function narrow(
  mention: Mention,
  scene: Scene,
  options: { except?: string | undefined; from?: Piece | undefined; keepRooms?: boolean } = {},
): Piece[] {
  const chosen = new Set(scene.selected.map((item) => item.id));
  let left = mention.candidates.filter(
    (piece) => piece.id !== options.except && !(mention.other && chosen.has(piece.id)),
  );
  const only = (keep: (piece: Piece) => boolean): void => {
    const kept = left.filter(keep);
    if (kept.length > 0) left = kept;
  };
  // "La cocina" es el artefacto antes que el recinto.
  if (!options.keepRooms) only((piece) => !ROOMS.has(piece.type));
  if (mention.state) only((piece) => piece.state === mention.state);
  if (mention.plural) return left;
  if (mention.side) left = onSide(left, mention.side, scene, options.from);
  if (left.length > 1) only((piece) => chosen.has(piece.id));
  return left;
}

const WORD = { left: /izquierd/, right: /derech/, up: /arriba/, down: /abajo/ } as const;

/** "La puerta de la izquierda": la que lo lleva en el nombre o la que está más a ese lado. */
function onSide(
  pieces: readonly Piece[],
  side: Direction,
  { doc, view }: Scene,
  from: Piece | undefined,
): Piece[] {
  const labelled = pieces.filter((piece) => WORD[side].test(plain(piece.name)));
  if (labelled.length > 0) return labelled;
  if (from && pieces.every((piece) => piece.type === "wall")) {
    const wall = wallOn(side, from, pieces, doc, view);
    return wall ? [wall] : [];
  }
  const ranked = pieces
    .map((piece) => ({ piece, far: along(onScreen({ x: 0, y: 0 }, piece.at, view), side) }))
    .sort((a, b) => b.far - a.far);
  const [first, second] = ranked;
  if (!first) return [];
  return !second || first.far - second.far >= FAR_APART_MM ? [first.piece] : [...pieces];
}

const along = ({ x, y }: { x: number; y: number }, side: Direction): number =>
  side === "right" ? x : side === "left" ? -x : side === "down" ? y : -y;

/** El muro más cercano a un lado de una pieza, de los que pasan frente a ella. */
export function wallOn(
  side: Direction,
  from: Piece,
  walls: readonly Piece[],
  doc: PlanDoc,
  view: View,
): Piece | undefined {
  return walls
    .flatMap((piece) => {
      const wall = doc.walls[piece.id];
      if (!wall || wall.kind === "demolish" || piece.id === from.id) return [];
      const near = nearestPoint(doc, piece, from.at);
      const ends = [wall.a, wall.b].some((end) => Math.hypot(end.x - near.x, end.y - near.y) < 1);
      const to = onScreen(from.at, near, view);
      const far = along(to, side);
      const beside = Math.hypot(to.x, to.y) - far < 1;
      return far > 0 && beside && !ends ? [{ piece, far }] : [];
    })
    .sort((a, b) => a.far - b.far)[0]?.piece;
}
