import type { Wall } from "@arquiagent/ops-schema";

import { shortHash, withMaterial } from "./hash.ts";
import { distance } from "./polygon.ts";
import type { PrismShape, Solid, Vec2 } from "./types.ts";

/** What is drawn while the plan does not say it, mm. */
export const ASSUMED = {
  ceilingH: 2400,
  slab: 100,
  equipmentH: 900,
  doorHead: 2000,
  passHead: 2100,
  windowSill: 1000,
  windowHead: 2000,
  edgeSize: 40,
} as const;

export function makeSolid(solid: Omit<Solid, "hash">): Solid {
  return { ...solid, hash: withMaterial(shortHash(solid.shape), solid.material) };
}

/** Rectangle on plan with its four faces named. `left` follows the same rule as the walls. */
export function box(
  origin: Vec2,
  dir: Vec2,
  range: { s0: number; s1: number; k0: number; k1: number; z0: number; z1: number },
): PrismShape {
  const n = { x: -dir.y, y: dir.x };
  const point = (s: number, k: number): Vec2 => ({
    x: origin.x + dir.x * s + n.x * k,
    y: origin.y + dir.y * s + n.y * k,
  });
  return {
    kind: "prism",
    footprint: [
      point(range.s1, range.k1),
      point(range.s1, range.k0),
      point(range.s0, range.k0),
      point(range.s0, range.k1),
    ],
    edge_faces: ["end", "right", "start", "left"],
    z0: range.z0,
    z1: range.z1,
  };
}

/** Unit vector from one end of a wall to the other. */
export const alongWall = (wall: Wall): Vec2 => {
  const len = distance(wall.a, wall.b);
  return { x: (wall.b.x - wall.a.x) / len, y: (wall.b.y - wall.a.y) / len };
};
