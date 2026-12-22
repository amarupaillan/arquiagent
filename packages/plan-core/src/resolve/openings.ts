import type { Op, Opening, Wall } from "@arquiagent/ops-schema";

import { type Doc, sortedIds } from "../doc.ts";
import { add, clean, dist, dot, EPS, type Point, scale, sub, unit } from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { capital, human, nameOf, of } from "../names.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { cornersIn } from "./sides.ts";
import { ask, option, stop } from "./stop.ts";
import { alignedVector, directionWords, isVertical, nearestDirection, opposite } from "./view.ts";

export function wallOf(doc: Doc, opening: Opening): Wall {
  return (
    own(doc.walls, opening.wall_id) ?? stop("Ese vano quedó sin muro: bórrelo y dibújelo de nuevo.")
  );
}

export function openingCenter(doc: Doc, opening: Opening): Point {
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  return add(wall.a, scale(dir, opening.offset + opening.width / 2));
}

/**
 * Tramo libre de un muro, en distancias desde `a`: sin lo que tapan los muros de las esquinas. Si
 * `near` cae justo en lo tapado, el tramo que le queda más cerca.
 */
export function freeSpan(doc: Doc, wall: Wall, near: number): readonly [number, number] {
  const dir = unit(sub(wall.b, wall.a));
  const length = dist(wall.a, wall.b);
  const all = interiorRooms(doc)
    .flatMap((room) => room.sides)
    .filter((side) => side.wall_ids.includes(wall.id))
    .map((side) => {
      const ends = [side.a, side.b].map((p) => clean(dot(sub(p, wall.a), dir)));
      return [Math.max(0, Math.min(...ends)), Math.min(length, Math.max(...ends))] as const;
    });
  if (all.length === 0) return [0, length];
  const away = ([lo, hi]: readonly [number, number]): number => Math.max(lo - near, near - hi, 0);
  const least = Math.min(...all.map(away));
  const spans = all.filter((span) => away(span) <= least);
  return [Math.max(...spans.map(([lo]) => lo)), Math.min(...spans.map(([, hi]) => hi))];
}

/** Hasta dónde puede correrse un vano sin salir de su tramo ni topar con el vano vecino. */
export function openingRange(doc: Doc, opening: Opening): readonly [number, number] {
  const wall = wallOf(doc, opening);
  let [lo, hi] = freeSpan(doc, wall, opening.offset + opening.width / 2);
  // Un vano que ya estaba metido en la esquina no se corrige sin que lo pidan.
  lo = Math.min(lo, opening.offset);
  hi = Math.max(hi, opening.offset + opening.width);
  for (const id of sortedIds(doc.openings)) {
    const other = doc.openings[id] as Opening;
    if (id === opening.id || other.wall_id !== opening.wall_id) continue;
    const end = other.offset + other.width;
    if (end <= opening.offset + EPS) lo = Math.max(lo, end);
    else if (other.offset >= opening.offset + opening.width - EPS) hi = Math.min(hi, other.offset);
  }
  return [lo, hi - opening.width];
}

export const openingMove = (opening: Opening, offset: number, wallId = opening.wall_id): Op => ({
  op: "opening.move",
  id: opening.id,
  wall_id: wallId,
  offset: clean(Math.max(0, offset)),
});

export function moveOpening(
  { doc, frame }: Ask,
  command: CommandOf<"move_by">,
  opening: Opening,
): Draft {
  const { direction, mm } = command;
  const name = nameOf(doc, opening.id);
  const words = directionWords(frame, direction);
  if (isVertical(frame, direction)) {
    if (opening.type !== "window") stop(`No se puede subir ni bajar ${name}: parte desde el piso.`);
    const { sill, head } = opening;
    if (sill === undefined || head === undefined) {
      stop("No sé a qué altura está la ventana. Dígame primero su antepecho y su alto.");
    }
    const up = direction === "up" ? mm : -mm;
    if (sill + up < 0)
      stop(`La ventana está a ${human(sill)} del piso: no puede bajar ${human(mm)}.`);
    const patch = { sill: clean(sill + up), head: clean(head + up) };
    return {
      ops: [{ op: "opening.set", id: opening.id, patch }],
      said: `Moví ${name} ${human(mm)} ${words}: el antepecho queda a ${human(patch.sill)}.`,
    };
  }
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  const wanted = dot(alignedVector(frame, direction, dir), dir);
  if (Math.abs(wanted) < 0.35) {
    const forward = nearestDirection(frame, dir);
    ask(
      `${capital(name)} solo puede correr a lo largo de su muro. ¿Hacia dónde?`,
      [forward, opposite(forward)].map((side) =>
        option(`${human(mm)} ${directionWords(frame, side)}`, { ...command, direction: side }),
      ),
    );
  }
  const [lo, hi] = openingRange(doc, opening);
  const target = opening.offset + Math.sign(wanted) * mm;
  const offset = clean(Math.min(hi, Math.max(lo, target)));
  const done = Math.abs(offset - opening.offset);
  if (Math.abs(offset - target) <= EPS) {
    return { ops: [openingMove(opening, target)], said: `Corrí ${name} ${human(mm)} ${words}.` };
  }
  if (done < 1) stop(`No se puede correr ${name} ${words}: ya está en el tope.`);
  return {
    ops: [openingMove(opening, offset)],
    said: `Corrí ${name} ${human(done)} ${words}, hasta el tope: los ${human(mm)} no cabían.`,
  };
}

/** Lleva un vano a un muro, a una esquina de su muro, o frente a un punto. */
export function snapOpening(
  { doc, frame }: Ask,
  command: CommandOf<"snap_to">,
  opening: Opening,
): Draft {
  const { target } = command;
  const name = nameOf(doc, opening.id);
  const center = openingCenter(doc, opening);
  if (command.angle) stop("Un vano no se puede girar: va siempre en la línea de su muro.");
  if (target.kind === "corner") {
    const corners = cornersIn(doc, center).filter((corner) => {
      const ids = corner.sides.map((side) => side.wallIds);
      const has = (id?: string): boolean =>
        id === undefined || ids.some((list) => list.includes(id));
      return has(opening.wall_id) && has(target.wall_a) && has(target.wall_b);
    });
    const toward = target.where && cornerDirection(target.where, frame.right, frame.up);
    const score = (p: Point): number => (toward ? -dot(p, toward) : dist(p, center));
    const [corner] = corners.sort((x, y) => score(x.point) - score(y.point));
    if (corner === undefined) stop(`El muro ${of(name)} no llega a esa esquina.`);
    const wall = wallOf(doc, opening);
    const dir = unit(sub(wall.b, wall.a));
    const at = dot(sub(corner.point, wall.a), dir);
    const gap = command.gap ?? 0;
    const ahead = dot(sub(center, wall.a), dir) >= at;
    const offset = ahead ? at + gap : at - gap - opening.width;
    return {
      ops: [openingMove(opening, offset)],
      said: `Dejé ${name} ${gap === 0 ? "justo en" : `a ${human(gap)} de`} la esquina.`,
    };
  }
  if (target.kind === "point") return slideOpening(doc, opening, target.at, "frente a ese punto");
  const wall = target.kind === "wall" ? own(doc.walls, target.wall_id) : undefined;
  if (wall === undefined) stop(`No sé cómo poner ${name} ahí. Dígame en qué muro va.`);
  const dir = unit(sub(wall.b, wall.a));
  const middle = dot(sub(center, wall.a), dir);
  const [lo, hi] = freeSpan(doc, wall, middle);
  if (hi - lo < opening.width - EPS) {
    stop(
      `${capital(name)} mide ${human(opening.width)} y ese muro tiene ${human(hi - lo)} libres.`,
    );
  }
  const gap = command.gap;
  const last = hi - opening.width;
  if (gap !== undefined && lo + gap > last + EPS) {
    stop(`${capital(name)} no cabe en ese muro a ${human(gap)} de la esquina.`);
  }
  // La separación se mide desde la esquina más cercana a donde el vano ya está.
  const start = middle - opening.width / 2;
  const [low, high] = [lo + (gap ?? 0), last - (gap ?? 0)];
  const nearest = Math.abs(start - low) <= Math.abs(start - high) ? low : high;
  const offset = gap === undefined ? Math.min(last, Math.max(lo, start)) : nearest;
  return {
    ops:
      opening.wall_id === wall.id && gap === undefined
        ? []
        : [openingMove(opening, offset, wall.id)],
    said: `Dejé ${name} en ese muro, a ${human(Math.min(offset - lo, last - offset))} de la esquina.`,
  };
}

/** Corre el vano por su muro hasta que su centro quede frente a un punto. */
export function slideOpening(doc: Doc, opening: Opening, p: Point, where: string): Draft {
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  const offset = clean(dot(sub(p, wall.a), dir) - opening.width / 2);
  const [lo, hi] = openingRange(doc, opening);
  const name = nameOf(doc, opening.id);
  if (offset < lo - EPS || offset > hi + EPS)
    stop(`Ahí no cabe ${name}: topa con otro vano o con la esquina.`);
  return {
    ops: Math.abs(offset - opening.offset) < EPS ? [] : [openingMove(opening, offset)],
    said: `Dejé ${name} ${where}: se corrió ${human(offset - opening.offset)}.`,
  };
}

/** Vector que apunta a la esquina de la pantalla que se nombró. */
export function cornerDirection(
  where: NonNullable<Extract<CommandOf<"snap_to">["target"], { kind: "corner" }>["where"]>,
  right: Point,
  up: Point,
): Point {
  const x = where.endsWith("right") ? 1 : -1;
  const y = where.startsWith("top") ? 1 : -1;
  return unit(add(scale(right, x), scale(up, y)));
}
