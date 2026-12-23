import { groupOf } from "@arquiagent/ops-schema";

import type { Part } from "../equipment/kit.ts";
import type { SimpleShape } from "../types.ts";
import { prism } from "./added.ts";
import { type Bounds, boundsOf, joined, type Range } from "./shape.ts";

/** Collar where a post or a leg holds a level, mm. */
const TALL = 40;
const PROUD = 4;

/**
 * What joins the levels and the worktop to the posts or legs: one part per level, all its collars as
 * one solid. Nobody sees them until the person asks for them, so the usual piece stays light.
 */
export function joints(parts: readonly Part[]): Part[] {
  const of = (...groups: string[]): Part[] => parts.filter((p) => groups.includes(groupOf(p.part)));
  const holders = of("post", "leg").map((p) => boundsOf([p.shape]));
  if (holders.length === 0) return [];
  const held = [...new Set([...of("shelf"), ...of("top")].map((p) => p.part))];
  return held
    .flatMap((on): Part[] => {
      const level = boundsOf(parts.filter((p) => p.part === on).map((p) => p.shape));
      const shape = joined(holders.flatMap((holder) => collar(holder, level)));
      return shape === undefined
        ? []
        : [{ name: "", part: "", on, idle: true, look: "steel", shape }];
    })
    .map((part, i) => ({ ...part, name: `joint_${i + 1}`, part: `joint_${i + 1}` }));
}

/** Around the post and under the level. A leg that ends lower than that holds it from its own end. */
function collar(holder: Bounds, level: Bounds): SimpleShape[] {
  const top = Math.min(level.z[0], holder.z[1]);
  const low = Math.max(holder.z[0], top - TALL);
  const reach = 200;
  if (top - low < 5 || level.z[0] - top > reach) return [];
  const wide = ([a, b]: Range): Range => [a - PROUD, b + PROUD];
  return [prism({ x: wide(holder.x), y: wide(holder.y), z: [low, top] })];
}
