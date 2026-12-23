import type { ServiceKind, State } from "@arquiagent/ops-schema";

import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  dist,
  dot,
  equipmentPolygon,
  leftNormal,
  type Point,
  pointInPolygon,
  scale,
  sub,
} from "../geometry.ts";
import { SERVICES } from "./kinds.ts";
import { runPolygon, servicePlace, serviceState } from "./place.ts";

export interface DrawingService {
  id: string;
  service: ServiceKind;
  /** Lo que va escrito dentro del círculo: "AF", "G". */
  code: string;
  state: State;
  /** Dónde está de verdad. */
  at: Point;
  /** Centro del círculo, que se corre para no tapar el muro ni a otro punto. */
  center: Point;
  radius: number;
  /** Canaleta vista desde arriba. */
  run?: Point[];
  /** Líneas hasta los equipos que sirve, si no están encima. */
  links: Array<[Point, Point]>;
  /** No sirve a ningún equipo. */
  loose: boolean;
}

/** Más cerca que esto se ve solo a qué equipo sirve. */
const TOUCHING_MM = 50;

export function drawServices(doc: Doc, textMm: number): DrawingService[] {
  const radius = textMm * 0.62;
  const taken: Point[] = [];
  return sortedIds(doc.services ?? {}).flatMap((id) => {
    const point = doc.services?.[id];
    const place = point && servicePlace(doc, point);
    if (point === undefined || place === undefined) return [];
    const { at, to, normal } = place;
    const start = to ? scale(add(at, to), 0.5) : at;
    const center = freeSpot(start, normal, radius, taken);
    taken.push(center);
    const links = point.equipment_ids.flatMap((equipmentId): Array<[Point, Point]> => {
      const equipment = doc.equipment[equipmentId];
      if (equipment === undefined) return [];
      const outline = equipmentPolygon(equipment);
      if (pointInPolygon(at, outline)) return [];
      const near = nearestOn(outline, center);
      return dist(nearestOn(outline, at), at) < TOUCHING_MM ? [] : [[center, near]];
    });
    return [
      {
        id,
        service: point.service,
        code: SERVICES[point.service].code,
        state: serviceState(doc, point),
        at,
        center,
        radius,
        ...(point.run && to ? { run: runPolygon(at, to, point.run.width) } : {}),
        links,
        loose: point.equipment_ids.length === 0,
      },
    ];
  });
}

/** Junto a su muro o sobre su lugar; si ya hay otro ahí, al lado. */
function freeSpot(
  at: Point,
  normal: Point | undefined,
  radius: number,
  taken: readonly Point[],
): Point {
  const out = normal ?? { x: 0, y: -1 };
  const side = leftNormal(out);
  const first = normal ? 1.15 : 0;
  const spots = [0, 1, 2].flatMap((row) =>
    [0, 1, -1, 2, -2, 3, -3].map((step) =>
      add(at, add(scale(out, radius * (first + row * 2.1)), scale(side, radius * 2.1 * step))),
    ),
  );
  const free = spots.find((spot) => taken.every((other) => dist(other, spot) >= radius * 2));
  return free ?? (spots[0] as Point);
}

export function nearestOn(outline: readonly Point[], p: Point): Point {
  let best = outline[0] as Point;
  outline.forEach((a, i) => {
    const side = sub(outline[(i + 1) % outline.length] as Point, a);
    const length = dot(side, side);
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), side) / length));
    const q = add(a, scale(side, t));
    if (dist(q, p) < dist(best, p)) best = q;
  });
  return best;
}
