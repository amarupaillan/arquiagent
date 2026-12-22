import type { Direction, PlanDoc, View } from "@arquiagent/plan-contract";
import { interiorRooms, pointInPolygon } from "@arquiagent/plan-core";

import { nearestPoint, type Point, piecesOf, screenSide } from "./pieces.ts";

/** Contorno por dentro de un recinto. null: sus muros no lo cierran. */
export function outlineOf(doc: PlanDoc, spaceId: string | undefined): readonly Point[] | null {
  const anchor = spaceId === undefined ? undefined : doc.spaces[spaceId]?.anchor;
  if (!anchor) return null;
  return interiorRooms(doc).find(({ polygon }) => pointInPolygon(anchor, polygon))?.polygon ?? null;
}

/** Los muros que dan a un recinto, y a qué lado se ven desde adentro. */
export function wallsOf(
  doc: PlanDoc,
  spaceId: string,
  view: View,
): Array<{ id: string; side: Direction }> {
  const outline = outlineOf(doc, spaceId);
  const anchor = doc.spaces[spaceId]?.anchor;
  if (!outline || !anchor) return [];
  return piecesOf(doc).flatMap((piece) => {
    const wall = doc.walls[piece.id];
    if (!wall || !faces(wall, outline)) return [];
    return [{ id: wall.id, side: screenSide(anchor, nearestPoint(doc, piece, anchor), view) }];
  });
}

/** Cuánto se entra desde la cara del muro para saber qué hay ahí. */
const INSIDE_MM = 30;
const SAMPLES = 20;

function faces(wall: PlanDoc["walls"][string], outline: readonly Point[]): boolean {
  const { a, b, thickness } = wall;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return false;
  const off = (thickness / 2 + INSIDE_MM) / length;
  const across = { x: -(b.y - a.y) * off, y: (b.x - a.x) * off };
  for (let step = 1; step < SAMPLES; step += 1) {
    const part = step / SAMPLES;
    const at = { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
    for (const way of [1, -1]) {
      if (pointInPolygon({ x: at.x + across.x * way, y: at.y + across.y * way }, outline))
        return true;
    }
  }
  return false;
}
