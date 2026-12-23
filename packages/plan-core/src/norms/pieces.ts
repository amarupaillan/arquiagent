import type { Equipment } from "@arquiagent/ops-schema";

import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  convexContains,
  convexDistance,
  convexOverlap,
  dist,
  EPS,
  equipmentPolygon,
  leftNormal,
  type Point,
  rotateVec,
  scale,
  sub,
  unit,
  wallPolygon,
} from "../geometry.ts";
import { classifyEquipment, type EquipmentKind, plain } from "../kinds.ts";
import { isOverhead } from "../labels.ts";
import { bodyOf } from "../resolve/body.ts";
import { standingElements } from "../resolve/neighbours.ts";

/** Por encima de esto se pasa por debajo: no estorba en el piso. */
const OVERHEAD_FROM_MM = 1500;

export interface Piece {
  id: string;
  kind: EquipmentKind;
  shape: Point[];
  item: Equipment;
}

/** Algo que ocupa piso: un equipo, un pilar o un muro. */
export interface Obstacle {
  id: string;
  shape: Point[];
  wall: boolean;
}

/** El plano como lo mira el revisor. Lo que se va a demoler no cuenta. */
export interface Floor {
  /** Equipos en el piso, también los que van dentro de un mesón. */
  pieces: Piece[];
  hoods: Piece[];
  /** Lo que angosta un paso. Un lavaplatos dentro de un mesón no se cuenta aparte. */
  obstacles: Obstacle[];
  walls: Obstacle[];
}

export function floorOf(doc: Doc): Floor {
  const all = sortedIds(doc.equipment).flatMap((id): Piece[] => {
    const item = doc.equipment[id];
    if (item === undefined || item.state === "demolish") return [];
    return [{ id, item, kind: classifyEquipment(item), shape: equipmentPolygon(item) }];
  });
  const above = (piece: Piece): boolean =>
    isOverhead(piece.item.label) ||
    piece.item.mount === "ceiling" ||
    (piece.item.base_z ?? 0) >= OVERHEAD_FROM_MM;
  // "Extractor de jugos" también se clasifica como campana, pero va sobre un mesón.
  const hoods = all.filter((piece) => piece.kind === "hood" && above(piece));
  const pieces = all.filter((piece) => !above(piece) && piece.kind !== "hood");
  const walls = sortedIds(doc.walls).flatMap((id): Obstacle[] => {
    const wall = doc.walls[id];
    if (wall === undefined || wall.kind === "demolish") return [];
    return [{ id, shape: wallPolygon(wall), wall: true }];
  });
  const inside = (piece: Piece): boolean =>
    pieces.some(
      (other) =>
        other !== piece &&
        convexContains(other.shape, piece.shape) &&
        // Dos piezas iguales, una encima de la otra: se queda la primera.
        (!convexContains(piece.shape, other.shape) || other.id < piece.id),
    );
  const standing = standingElements(doc).flatMap((id): Obstacle[] => {
    const body = bodyOf(doc, id);
    return body ? [{ id, shape: body.outline, wall: false }] : [];
  });
  const obstacles = [
    ...pieces
      .filter((piece) => !inside(piece))
      .map(({ id, shape }) => ({ id, shape, wall: false })),
    ...standing,
    ...walls,
  ];
  return { pieces, hoods, obstacles, walls };
}

/** Lo eléctrico no lleva llama ni gas. Sin decirlo, se supone a gas: es lo que más cuida. */
export const isElectric = (piece: Piece): boolean =>
  /\b(electric[oa]s?|induccion|vitroceramic[oa]s?)\b/.test(plain(piece.item.label));

export interface Gap {
  mm: number;
  from: Point;
  to: Point;
}

const TIE_MM = 1e-3;

/** Lo que separa dos figuras convexas, y por dónde. */
export function gapBetween(a: readonly Point[], b: readonly Point[]): Gap {
  const mm = convexDistance(a, b);
  // Entre dos caras paralelas hay muchos puntos a la misma distancia: vale el medio de todos. Quedarse
  // con una esquina pondría el paso al ras de la pieza de al lado.
  let best = Infinity;
  let ties: Array<Omit<Gap, "mm">> = [];
  const look = (points: readonly Point[], edges: readonly Point[], flip: boolean): void => {
    for (const point of points) {
      edges.forEach((start, i) => {
        const near = nearestOn(point, start, edges[(i + 1) % edges.length] as Point);
        const away = dist(point, near);
        if (away > best + TIE_MM) return;
        if (away < best - TIE_MM) ties = [];
        best = Math.min(best, away);
        ties.push(flip ? { from: near, to: point } : { from: point, to: near });
      });
    }
  };
  look(a, b, false);
  look(b, a, true);
  const middleOf = (points: readonly Point[]): Point => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
  };
  return { mm, from: middleOf(ties.map((t) => t.from)), to: middleOf(ties.map((t) => t.to)) };
}

function nearestOn(p: Point, a: Point, b: Point): Point {
  const edge = sub(b, a);
  const size = edge.x * edge.x + edge.y * edge.y;
  if (size < EPS) return a;
  const t = ((p.x - a.x) * edge.x + (p.y - a.y) * edge.y) / size;
  return add(a, scale(edge, Math.min(1, Math.max(0, t))));
}

export const middle = ({ from, to }: Gap): Point => ({
  x: (from.x + to.x) / 2,
  y: (from.y + to.y) / 2,
});

/** ¿Hay algo entre los dos? Un muro separa el calor y corta el paso. */
export function isOpen(
  gap: Gap,
  between: readonly Obstacle[],
  except: readonly string[] = [],
): boolean {
  if (gap.mm < 2) return true;
  const side = scale(leftNormal(unit(sub(gap.to, gap.from))), 1);
  const path = [add(gap.from, side), add(gap.to, side), sub(gap.to, side), sub(gap.from, side)];
  return !between.some(({ id, shape }) => !except.includes(id) && convexOverlap(path, shape));
}

/** Lado del dibujo. El eje y va hacia abajo. */
export type Side = "left" | "right" | "top" | "bottom";
export const sideOf = (v: Point): Side =>
  Math.abs(v.x) >= Math.abs(v.y) ? (v.x < 0 ? "left" : "right") : v.y < 0 ? "top" : "bottom";
export const OPPOSITE: Record<Side, Side> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Caja de una figura en ejes girados `deg`. */
export function rectIn(shape: readonly Point[], deg: number): Rect {
  const turned = shape.map((p) => rotateVec(p, -deg));
  const xs = turned.map((p) => p.x);
  const ys = turned.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
export const cornersOf = ({ x0, y0, x1, y1 }: Rect): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
/** De los ejes girados al plano. */
export const outOf = (deg: number, p: Point): Point => rotateVec(p, deg);
