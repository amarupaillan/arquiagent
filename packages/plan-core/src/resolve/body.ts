import type { Attach, Element, Op } from "@arquiagent/ops-schema";

import type { Doc } from "../doc.ts";
import {
  add,
  addRotation,
  centroid,
  cleanPt,
  dist,
  type Point,
  rotateVec,
  scale,
  sub,
} from "../geometry.ts";
import { stop } from "./stop.ts";

/** Pieza que se puede poner en cualquier parte del piso: equipo, cenefa o elemento. */
export interface Body {
  id: string;
  kind: "equipment" | "soffit" | "element";
  /** Contorno visto desde arriba. */
  outline: Point[];
  center: Point;
  /** Giro del eje propio, en grados. Un elemento de un solo punto no gira: 0. */
  rotation: number;
  attach?: Attach | undefined;
}

export const own = <T>(record: Record<string, T>, id: string): T | undefined =>
  Object.hasOwn(record, id) ? record[id] : undefined;

export function bodyOf(doc: Doc, id: string): Body | undefined {
  const equipment = own(doc.equipment, id);
  if (equipment) {
    const { position: center, rotation, footprint, attach } = equipment;
    const outline = boxOutline(footprint.w, footprint.d).map((p) =>
      add(center, rotateVec(p, rotation)),
    );
    return { id, kind: "equipment", outline, center, rotation, attach };
  }
  const soffit = own(doc.soffits, id);
  if (soffit) {
    const { polygon, attach } = soffit;
    const rotation = soffitAxisDeg(polygon);
    return { id, kind: "soffit", outline: polygon, center: centroid(polygon), rotation, attach };
  }
  const element = own(doc.elements, id);
  if (!element) return undefined;
  const section = sectionOutline(element);
  const outline = element.path.flatMap((p) => section.map((q) => add(p, q)));
  const center = scale(element.path.reduce(add, { x: 0, y: 0 }), 1 / element.path.length);
  const rotation = element.path.length > 1 ? longestEdgeDeg(element.path, false) : 0;
  return { id, kind: "element", outline, center, rotation };
}

const boxOutline = (w: number, d: number): Point[] => [
  { x: -w / 2, y: -d / 2 },
  { x: w / 2, y: -d / 2 },
  { x: w / 2, y: d / 2 },
  { x: -w / 2, y: d / 2 },
];

function sectionOutline({ section, path }: Element): Point[] {
  if (section.kind === "round") {
    return Array.from({ length: 24 }, (_, i) =>
      rotateVec({ x: section.diameter / 2, y: 0 }, i * 15),
    );
  }
  // En un recorrido, `d` es el alto de la pieza; visto desde arriba solo cuenta el ancho.
  return path.length > 1 ? boxOutline(section.w, section.w) : boxOutline(section.w, section.d);
}

const SAME_LENGTH = 1e-3;

function longestEdgeDeg(points: readonly Point[], closed = true): number {
  let best = 0;
  let deg = 0;
  points.forEach((from, i) => {
    const to = points[i + 1] ?? (closed ? points[0] : undefined);
    if (to === undefined || dist(from, to) <= best + SAME_LENGTH) return;
    best = dist(from, to);
    deg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  });
  return deg;
}

/** El canto más largo. En un triángulo que cruza una esquina, el lado que va contra un muro. */
function soffitAxisDeg(polygon: readonly Point[]): number {
  if (polygon.length !== 3) return longestEdgeDeg(polygon);
  const sides = polygon.map((from, i) => [from, polygon[(i + 1) % 3] as Point] as const);
  const byLength = sides.sort(([a, b], [c, d]) => {
    const longer = dist(c, d) - dist(a, b);
    // Dos lados iguales no cambian de orden por el ruido que deja un giro.
    return Math.abs(longer) < SAME_LENGTH ? 0 : longer;
  });
  return longestEdgeDeg(byLength[1] ?? polygon, false);
}

/** Ejes propios de una pieza: el primero, a lo ancho; el segundo, hacia el frente. */
export const axesOf = (rotation: number): readonly [Point, Point] => [
  rotateVec({ x: 1, y: 0 }, rotation),
  rotateVec({ x: 0, y: 1 }, rotation),
];

/** Contorno girado `deg` en torno al centro, relativo a él. */
export const relativeOutline = (body: Body, deg = 0): Point[] =>
  body.outline.map((p) => rotateVec(sub(p, body.center), deg));

/** Cuánto sobresale un contorno relativo en contra de `normal`: lo que hay entre el centro y la cara. */
export const reach = (outline: readonly Point[], normal: Point): number =>
  Math.max(...outline.map((p) => -(p.x * normal.x + p.y * normal.y)));

const SAME_MM = 1e-6;

/**
 * Operaciones que dejan la pieza con su centro en `center` y girada `deg` más. `attach`: sin dato,
 * se conserva. Si ya está ahí no se repite el movimiento, así pedir dos veces lo mismo no cambia nada.
 */
export function placeOps(doc: Doc, body: Body, center: Point, deg = 0, attach?: Attach): Op[] {
  const { id } = body;
  const moved = dist(center, body.center) > SAME_MM || Math.abs(deg) > SAME_MM;
  const shift = cleanPt(sub(center, body.center));
  const move = (p: Point): { x: number; y: number } =>
    deg === 0 ? cleanPt(add(p, shift)) : cleanPt(add(center, rotateVec(sub(p, body.center), deg)));
  switch (body.kind) {
    case "equipment": {
      const ops: Op[] = [];
      if (moved) {
        const position = move(body.center);
        const turn = deg === 0 ? {} : { rotation: addRotation(body.rotation, deg) };
        ops.push({ op: "equipment.move", id, position, ...turn });
      }
      if (attach) ops.push({ op: "equipment.set", id, patch: { attach } });
      return ops;
    }
    case "soffit": {
      const polygon = moved ? { polygon: body.outline.map(move) } : {};
      if (!moved && !attach) return [];
      return [{ op: "soffit.set", id, patch: { ...polygon, ...(attach ? { attach } : {}) } }];
    }
    case "element":
      return moved ? placeElement(own(doc.elements, id) as Element, move, deg) : [];
  }
}

function placeElement(element: Element, move: (p: Point) => Point, deg: number): Op[] {
  const { id, path, section } = element;
  const patch: Extract<Op, { op: "element.set" }>["patch"] = {
    path: path.map((p) => ({ ...p, ...move(p) })),
  };
  if (deg !== 0 && path.length === 1 && section.kind === "rect") {
    const quarters = Math.abs(deg) / 90;
    if (Math.abs(quarters - Math.round(quarters)) > SAME_MM) {
      stop("Un pilar solo se puede girar en cuartos de vuelta.");
    }
    if (Math.round(quarters) % 2 === 1) {
      patch.section = { kind: "rect", w: section.d, d: section.w };
    }
  }
  return [{ op: "element.set", id, patch }];
}
