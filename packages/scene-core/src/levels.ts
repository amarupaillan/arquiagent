import type { Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { floorSampler, type LevelPart, levelsInOrder, partsOf } from "@arquiagent/plan-core";

import { cleanPolygon, distance, polygonArea, segmentDistance } from "./polygon.ts";
import { heightRange } from "./profile.ts";
import { subtract } from "./subtract.ts";
import type { HeightProfile, Vec2 } from "./types.ts";

/** A piece of the floor of a room, flat or sloping one way. */
export interface FloorPart {
  /** The level it belongs to. Without it: what is left of the floor of the room. */
  readonly level?: string;
  readonly polygon: Vec2[];
  readonly low: number;
  readonly high: number;
  /** Only when it slopes. */
  readonly top?: HeightProfile;
}

export interface Levels {
  /** Over the floor of the room, mm. */
  heightAt(p: Vec2): number;
  /** The floor of a room cut into its levels. `undefined`: none of them is in it. */
  floorOf(room: readonly Vec2[], floorZ: number, walls: readonly Wall[]): FloorPart[] | undefined;
}

/** Floors at other heights. `undefined`: the plan has none, and everything stays as it was. */
export function levelsOf(plan: PlanDoc): Levels | undefined {
  if (plan.floor_levels === undefined) return undefined;
  // The room is added apart: here the rooms are the ones of the phase that is being drawn.
  const sample = floorSampler({ ...plan, spaces: {} });
  const levels = levelsInOrder(plan).map((level) => ({ level, parts: partsOf(plan, level) }));
  return {
    heightAt: (p) => sample(p).z,
    floorOf: (room, floorZ, walls) => {
      const taken: Vec2[][] = [];
      const out: FloorPart[] = [];
      // The smallest first: it is the one that counts where two of them overlap.
      for (const { level, parts } of levels) {
        const whole = toAxes(level.polygon, room, walls);
        const mine = common(room, whole).flatMap((piece) => subtract(piece, taken));
        if (mine.length === 0) continue;
        taken.push(whole);
        for (const part of parts) {
          const pieces = part.region
            ? mine.flatMap((piece) => common(piece, part.region as Vec2[]))
            : mine;
          out.push(...pieces.map((polygon) => floorPart(level.id, polygon, part, floorZ)));
        }
      }
      if (out.length === 0) return undefined;
      const rest = subtract(room, taken).map((polygon) => ({ polygon, low: floorZ, high: floorZ }));
      return [...rest, ...out];
    },
  };
}

function floorPart(level: string, polygon: Vec2[], part: LevelPart, floorZ: number): FloorPart {
  const z = floorZ + part.z;
  if (part.slope === 0) return { level, polygon, low: z, high: z };
  const u = polygon.map(
    (p) => (p.x - part.origin.x) * part.dir.x + (p.y - part.origin.y) * part.dir.y,
  );
  const ends = [Math.min(...u), Math.max(...u)];
  const top: HeightProfile = {
    origin: part.origin,
    dir: part.dir,
    points: ends.map((at) => ({ u: at, h: z + part.slope * at })),
  };
  const { min, max } = heightRange(top, polygon);
  return { level, polygon, low: min, high: max, top };
}

/** What two outlines share. */
const common = (a: readonly Vec2[], b: readonly Vec2[]): Vec2[][] => {
  const outside = subtract(a, [b]);
  if (outside.length === 0) return [cleanPolygon(a)];
  return subtract(a, outside).filter((piece) => polygonArea(piece) > 100);
};

/**
 * A level is drawn up to the inner faces of the walls and the floor of a room reaches their axes: the
 * corners on a wall go in under it, so no strip of the other floor is left in a doorway.
 */
function toAxes(polygon: readonly Vec2[], room: readonly Vec2[], walls: readonly Wall[]): Vec2[] {
  const sides = room.map((a, i) => ({ a, b: room[(i + 1) % room.length] as Vec2 }));
  return polygon.map((p) => {
    const near = sides.filter(({ a, b }) => {
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const wall = walls.find((w) => segmentDistance(middle, w.a, w.b) < 1);
      return wall !== undefined && segmentDistance(p, a, b) <= wall.thickness / 2 + 5;
    });
    const [first, ...rest] = near;
    if (first === undefined) return p;
    const second = rest.find((side) => Math.abs(turnOf(first, side)) > 0.1);
    return second === undefined ? footOn(first, p) : (meet(first, second) ?? p);
  });
}

interface Side {
  readonly a: Vec2;
  readonly b: Vec2;
}
const dirOf = ({ a, b }: Side): Vec2 => {
  const length = distance(a, b);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};
const turnOf = (p: Side, q: Side): number => {
  const [u, v] = [dirOf(p), dirOf(q)];
  return u.x * v.y - u.y * v.x;
};
function footOn(side: Side, p: Vec2): Vec2 {
  const dir = dirOf(side);
  const s = (p.x - side.a.x) * dir.x + (p.y - side.a.y) * dir.y;
  return { x: side.a.x + dir.x * s, y: side.a.y + dir.y * s };
}
function meet(p: Side, q: Side): Vec2 | undefined {
  const [u, v] = [dirOf(p), dirOf(q)];
  const turn = u.x * v.y - u.y * v.x;
  if (Math.abs(turn) < 1e-9) return undefined;
  const s = ((q.a.x - p.a.x) * v.y - (q.a.y - p.a.y) * v.x) / turn;
  return { x: p.a.x + u.x * s, y: p.a.y + u.y * s };
}
