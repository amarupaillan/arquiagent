import type { Vec } from "./orbit.ts";
import type { Ray } from "./screen.ts";

/** A piece held by the place where it was touched. */
export interface Grip {
  readonly at: Vec;
  /** The surface on which the place slides: level, or facing the person. */
  readonly normal: Vec;
}

/** A ray flatter than this would send the piece metres away with a tremble of the hand. */
const FLAT = 0.12;
/** Further than this there is no kitchen, metres. */
const FAR = 60;

/**
 * Pieces slide on the floor. What is seen edge-on (a hood at the height of the eyes) goes only
 * sideways: how far it is cannot be told from the screen.
 */
export function gripAt(at: Vec, ray: Ray): Grip {
  if (Math.abs(ray.dir.y) >= FLAT) return { at, normal: { x: 0, y: 1, z: 0 } };
  const length = Math.hypot(ray.dir.x, ray.dir.z) || 1;
  return { at, normal: { x: ray.dir.x / length, y: 0, z: ray.dir.z / length } };
}

/**
 * How much the piece moved in the plan, in millimetres, for the place to be under the finger. `null`:
 * the finger is over the horizon.
 */
export function slideOf({ at, normal }: Grip, { from, dir }: Ray): { x: number; y: number } | null {
  const facing = dir.x * normal.x + dir.y * normal.y + dir.z * normal.z;
  const level = normal.y !== 0;
  if (Math.abs(facing) < (level ? 0.02 : FLAT)) return null;
  const away = (at.x - from.x) * normal.x + (at.y - from.y) * normal.y + (at.z - from.z) * normal.z;
  const t = away / facing;
  if (t <= 0 || t > FAR) return null;
  return { x: (from.x + dir.x * t - at.x) * 1000, y: (from.z + dir.z * t - at.z) * 1000 };
}

/** Where on the floor something is seen, in millimetres of the plan. `null`: over the horizon. */
export const floorAt = (ray: Ray): { x: number; y: number } | null =>
  slideOf({ at: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 } }, ray);
