import type { Ceiling, Op } from "@arquiagent/ops-schema";

import { roomAt } from "../ceiling.ts";
import type { Doc } from "../doc.ts";
import { sortedIds } from "../doc.ts";
import { clean, cleanPt, dot, type Point, sub } from "../geometry.ts";
import { interiorRooms, type InteriorRoom } from "../interior.ts";
import { human } from "../names.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { ask, option, stop } from "./stop.ts";
import { alignedVector, directionWords } from "./view.ts";

type SetCeiling = CommandOf<"set_ceiling">;
type Shape = Ceiling["shape"];

/**
 * Cielo plano o inclinado. Sin recinto y plano, cambia todo el plano: la altura general y cada cielo
 * que haya. Uno inclinado necesita un recinto, porque la pendiente va de una pared a la otra.
 */
export function setCeiling(context: Ask, command: SetCeiling): Draft {
  const { doc, frame } = context;
  const { h, to, space_id } = command;
  if (space_id !== undefined && !own(doc.spaces, space_id))
    stop("Ese recinto ya no está en el plano.");
  if (to === undefined) {
    const shape: Shape = { kind: "flat", h };
    if (space_id !== undefined) {
      const name = doc.spaces[space_id]?.name ?? "";
      return {
        ops: [coverSpace(doc, space_id, shape)],
        said: `Dejé el cielo de ${name} a ${human(h)}.`,
      };
    }
    const ceilings = sortedIds(doc.ceilings);
    const ops: Op[] = [
      { op: "level.set", patch: { ceiling_h: h } },
      ...ceilings.map((id): Op => ({ op: "ceiling.set", id, patch: { shape } })),
    ];
    return { ops, said: `Dejé el cielo de todo el plano a ${human(h)}.` };
  }

  const rooms = interiorRooms(doc);
  const spaces = sortedIds(doc.spaces);
  const id = space_id ?? (spaces.length === 1 ? spaces[0] : undefined);
  if (id === undefined && spaces.length > 1) {
    ask(
      "¿De qué recinto es el cielo inclinado?",
      spaces.map((space) => option(doc.spaces[space]?.name ?? "", { ...command, space_id: space })),
    );
  }
  const anchor = id === undefined ? undefined : doc.spaces[id]?.anchor;
  const room = anchor ? roomAt(rooms, anchor) : rooms.length === 1 ? rooms[0] : undefined;
  if (room === undefined) {
    stop("No puedo inclinar el cielo: los muros de ese recinto no están cerrados.");
  }
  const shape = slope(room, alignedVector(frame, to.direction, longestDir(room)), h, to.h);
  const op: Op =
    id === undefined
      ? { op: "ceiling.add", polygon: room.polygon.map(cleanPt), shape }
      : coverSpace(doc, id, shape);
  const name = id === undefined ? "" : ` de ${doc.spaces[id]?.name}`;
  const words = directionWords({ ...frame, upIsVertical: false }, to.direction);
  return {
    ops: [op],
    said: `Dejé el cielo${name} inclinado: parte a ${human(h)} y llega a ${human(to.h)} ${words}.`,
  };
}

/** Cambia el cielo que cubre el recinto entero, o lo crea. Las zonas dibujadas aparte no se tocan. */
function coverSpace(doc: Doc, spaceId: string, shape: Shape): Op {
  const id = sortedIds(doc.ceilings).find((ceilingId) => {
    const ceiling = doc.ceilings[ceilingId];
    return ceiling?.space_id === spaceId && ceiling.polygon === undefined;
  });
  return id === undefined
    ? { op: "ceiling.add", space_id: spaceId, shape }
    : { op: "ceiling.set", id, patch: { shape } };
}

const longestDir = (room: InteriorRoom): Point => {
  const [side] = [...room.sides].sort((x, y) => y.length - x.length);
  const v = side ? sub(side.b, side.a) : { x: 1, y: 0 };
  const length = Math.hypot(v.x, v.y);
  return { x: v.x / length, y: v.y / length };
};

/** Corte recto de una cara interior a la otra, en la dirección en que sube o baja. */
function slope(room: InteriorRoom, dir: Point, from: number, to: number): Shape {
  const start = room.polygon.reduce((best, p) => (dot(p, dir) < dot(best, dir) - 1e-6 ? p : best));
  const span = Math.max(...room.polygon.map((p) => dot(sub(p, start), dir)));
  const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
  return {
    kind: "profile",
    origin: cleanPt(start),
    dir_deg: clean(deg < 0 ? deg + 360 : deg),
    points: [
      { u: 0, h: from },
      { u: clean(span), h: to },
    ],
  };
}
