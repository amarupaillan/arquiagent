import type { Equipment, OpeningType } from "@arquiagent/ops-schema";
import { type Doc, type InteriorRoom, interiorRooms, pointInPolygon } from "@arquiagent/plan-core";
import { add, cross, dist, dot, type Point, scale, sub, unit } from "./geometry.ts";

/** Error of a plan measure that does not say its own. */
const PLAN_ERROR_MM = { verified: 5, read: 20, assumed: 40 } as const;
/** A plan drawn or imported, with nothing said about where the measure comes from. */
const DRAWN_ERROR_MM = 20;
/** A camera measure that came without its error. */
const CAMERA_ERROR_MM = 60;

export interface Side {
  readonly walls: readonly string[];
  readonly a: Point;
  readonly b: Point;
  readonly dir: Point;
  /** Towards the inside of the room. */
  readonly inward: Point;
  readonly length: number;
  /** How far off this face may be, one standard deviation. */
  readonly error: number;
  /** How far off `length` may be. */
  readonly lengthError: number;
  /** Somebody measured the two walls that say where this face is. */
  readonly measured: boolean;
}

export interface Hole {
  readonly id: string;
  /** Index in `sides`. */
  readonly side: number;
  readonly center: Point;
  readonly width: number;
  readonly type: OpeningType;
  readonly error: number;
}

export interface RoomView {
  readonly id: string;
  readonly polygon: readonly Point[];
  readonly sides: readonly Side[];
  readonly holes: readonly Hole[];
  readonly pieces: readonly Equipment[];
}

/** Error in millimetres of `<id>.<field>`. */
export function errorOf(doc: Doc, key: string, from: "survey" | "plan"): number {
  const fact = doc.facts[key];
  if (fact?.error_mm !== undefined) return fact.error_mm;
  if (from === "survey" && fact?.sure !== "verified") return CAMERA_ERROR_MM;
  return fact ? PLAN_ERROR_MM[fact.sure] : DRAWN_ERROR_MM;
}

export const isMeasured = (doc: Doc, key: string): boolean => doc.facts[key]?.sure === "verified";

/** The rooms of a plan by their inner faces, with what hangs on them. */
export function roomsOf(doc: Doc, from: "survey" | "plan"): RoomView[] {
  return interiorRooms(doc).map((room) => viewOf(doc, room, from));
}

function viewOf(doc: Doc, room: InteriorRoom, from: "survey" | "plan"): RoomView {
  const count = room.sides.length;
  const lengthError = (i: number): number =>
    Math.max(
      ...(room.sides[(i + count) % count]?.wall_ids ?? []).map((id) =>
        errorOf(doc, `${id}.length`, from),
      ),
    );
  const lengthMeasured = (i: number): boolean =>
    (room.sides[(i + count) % count]?.wall_ids ?? []).every((id) =>
      isMeasured(doc, `${id}.length`),
    );
  // A face is where the walls at its two ends say it is.
  const sides = room.sides.map(({ wall_ids, a, b, length, inward }, i): Side => ({
    walls: wall_ids,
    a,
    b,
    dir: unit(sub(b, a)),
    inward,
    length,
    lengthError: lengthError(i),
    error: Math.max(lengthError(i - 1), lengthError(i + 1)),
    measured: lengthMeasured(i - 1) && lengthMeasured(i + 1),
  }));
  const holes = Object.values(doc.openings).flatMap((opening): Hole[] => {
    const wall = doc.walls[opening.wall_id];
    if (!wall || opening.state === "demolish") return [];
    const along = unit(sub(wall.b, wall.a));
    const onAxis = add(wall.a, scale(along, opening.offset + opening.width / 2));
    const side = sides.findIndex(({ walls, a, dir, length }) => {
      const at = dot(sub(onAxis, a), dir);
      return walls.includes(wall.id) && at > 0 && at < length;
    });
    const host = sides[side];
    if (!host) return [];
    return [
      {
        id: opening.id,
        side,
        center: add(host.a, scale(host.dir, dot(sub(onAxis, host.a), host.dir))),
        width: opening.width,
        type: opening.type,
        // It is measured from a corner, that has its own error.
        error: Math.hypot(
          Math.max(
            errorOf(doc, `${opening.id}.offset`, from),
            errorOf(doc, `${opening.id}.width`, from) / 2,
          ),
          host.lengthError / 2,
        ),
      },
    ];
  });
  return {
    id: room.id,
    polygon: room.polygon,
    sides,
    holes,
    pieces: Object.values(doc.equipment).filter(
      ({ position, state }) => state !== "demolish" && pointInPolygon(position, room.polygon),
    ),
  };
}

/** How two faces stand: only the ones that look the same way and run side by side are compared. */
export interface Facing {
  /** How far `p` is from `q`, positive towards the inside of the room of `q`. */
  readonly off: number;
  /** What the two have in common, along `q`. */
  readonly shared: number;
  readonly from: number;
  readonly to: number;
}

/** Turned more than this, two faces are not the same wall. A short one, seen with error, turns more. */
const parallel = (length: number, error: number): number =>
  Math.min(0.35, Math.max(Math.sin((6 * Math.PI) / 180), (3 * error) / length));

/** `a`, `b`: ends of a survey face, already put over the plan. `error`: how far off they may be. */
export function facing(a: Point, b: Point, q: Side, error: number): Facing | null {
  const dir = unit(sub(b, a));
  if (Math.abs(cross(dir, q.dir)) > parallel(dist(a, b), error) || dot(dir, q.dir) < 0) return null;
  const [start, end] = [dot(sub(a, q.a), q.dir), dot(sub(b, q.a), q.dir)];
  const [from, to] = [Math.max(0, start), Math.min(q.length, end)];
  if (to <= from) return null;
  const middle = ((from + to) / 2 - start) / (end - start || 1);
  const point = add(a, scale(sub(b, a), middle));
  return { off: dot(sub(point, q.a), q.inward), shared: to - from, from, to };
}

/** The error of the two together. Never less than what a drawing rounds. */
export const together = (a: number, b: number): number => Math.max(8, Math.hypot(a, b));
