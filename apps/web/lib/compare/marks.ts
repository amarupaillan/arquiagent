import type { Doc, Drawing } from "@arquiagent/plan-core";

import { boxOf, centerOf, type Point } from "../../components/plan/geometry";
import { piecesOf } from "../../components/plan/pieces";
import type { PlanExtras } from "../../components/plan/plan-view";
import type { Entry } from "./comparison";
import type { ComparedKind } from "./kinds";

/** Un cambio puesto en el dibujo: qué figuras se resaltan y dónde va su número. */
export interface Mark {
  n: number;
  kind: ComparedKind;
  id: string;
  shapes: Point[][];
  at: Point;
}

export type Side = "before" | "after";

/**
 * Lo que se resalta en una de las dos versiones. `radius`: el del círculo del número, en mm. `names`:
 * dónde quedó escrito el nombre de cada recinto, y `text` el alto de esa letra.
 */
export function marksOf(
  doc: Doc,
  drawing: Drawing,
  entries: readonly Entry[],
  side: Side,
  radius: number,
  names: PlanExtras["rooms"],
  text: number,
): Mark[] {
  const pieces = new Map(piecesOf(doc, drawing).map((piece) => [piece.id, piece]));
  const taken: Point[] = [];
  return entries.flatMap(({ n, kind, ...ids }) =>
    ids[side].flatMap((id): Mark[] => {
      const piece = pieces.get(id);
      const biggest = piece?.shapes[0];
      if (!piece || !biggest) return [];
      // Un recinto entero pintado taparía lo demás: solo lleva su número.
      const room = piece.kind === "space";
      const spot = room
        ? besideName(
            names.find((name) => name.id === id),
            centerOf(biggest),
            radius * 1.2,
            text,
          )
        : cornerOf(biggest, piece.kind);
      const at = freeSpot(spot, taken, radius);
      taken.push(at);
      return [{ n, kind, id, shapes: room ? [] : piece.shapes, at }];
    }),
  );
}

/** Al lado izquierdo del nombre del recinto: encima lo taparía. */
function besideName(
  name: PlanExtras["rooms"][number] | undefined,
  center: Point,
  gap: number,
  text: number,
): Point {
  if (!name) return center;
  const half = (Math.max(name.name.length * 0.62, 4) * text) / 2;
  return { x: name.at.x - half - gap, y: name.at.y };
}

/** En la esquina, para no tapar el nombre. Un muro o un vano es angosto y lo lleva al medio. */
function cornerOf(shape: readonly Point[], kind: string): Point {
  if (kind === "wall" || kind === "opening") return centerOf(shape);
  const box = boxOf(shape);
  return { x: box.x0, y: box.y0 };
}

/** El lugar libre más cercano para un número: dos encimados no se leen. */
function freeSpot(spot: Point, taken: readonly Point[], radius: number): Point {
  const free = (p: Point): boolean =>
    taken.every((other) => Math.hypot(p.x - other.x, p.y - other.y) >= radius * 2.1);
  if (free(spot)) return { x: spot.x, y: spot.y };
  for (let ring = 1; ring <= 6; ring += 1) {
    for (let step = 0; step < 8; step += 1) {
      // Primero hacia la izquierda: a la derecha está el nombre.
      const angle = Math.PI + (step * Math.PI) / 4;
      const away = radius * 2.2 * ring;
      const p = { x: spot.x + Math.cos(angle) * away, y: spot.y + Math.sin(angle) * away };
      if (free(p)) return p;
    }
  }
  return { x: spot.x, y: spot.y };
}

/** De dónde a dónde se movió cada pieza. Para verlo con las dos versiones encimadas. */
export function movesOf(before: readonly Mark[], after: readonly Mark[]): Array<[Point, Point]> {
  return after.flatMap((mark): Array<[Point, Point]> => {
    if (mark.kind !== "moved") return [];
    const old = before.find((item) => item.n === mark.n);
    const [from, to] = [old?.shapes[0], mark.shapes[0]];
    return from && to ? [[centerOf(from), centerOf(to)]] : [];
  });
}
