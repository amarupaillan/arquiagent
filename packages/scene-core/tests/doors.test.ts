import type { Opening } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { planSolids } from "../src/solids.ts";
import { room } from "./room.ts";

const LEAVES = ["swing", "sliding", "strip", "cold_room"] as const;
const drawn = (over: Partial<Opening>) => {
  const door: Opening = {
    id: "p1",
    wall_id: "w1",
    offset: 2000,
    width: 900,
    type: "door",
    head: 2000,
    ...over,
  };
  return planSolids(room({ openings: { p1: door } })).solids.filter((s) => s.entity === "p1");
};
const box = (list: ReturnType<typeof drawn>) => {
  const all = list.map(({ shape }) => {
    if (shape.kind !== "prism") throw new Error(shape.kind);
    return shape;
  });
  const flat = all.flatMap((shape) => shape.footprint);
  return {
    x: [Math.min(...flat.map((p) => p.x)), Math.max(...flat.map((p) => p.x))],
    y: [Math.min(...flat.map((p) => p.y)), Math.max(...flat.map((p) => p.y))],
    z: [Math.min(...all.map((s) => s.z0)), Math.max(...all.map((s) => s.z1))],
  };
};
const named = (list: ReturnType<typeof drawn>, word: string) =>
  list.filter((s) => s.id.startsWith(`p1/${word}`));

describe("door leaves in 3D", () => {
  it("a door that says hinged is the same as one that says nothing", () => {
    expect(drawn({ leaf: "hinged" })).toEqual(drawn({}));
  });

  it.each(LEAVES.flatMap((leaf) => (["left", "right", "double"] as const).map((s) => [leaf, s])))(
    "%s, %s: solid parts with their own names, under the ceiling",
    (leaf, swing) => {
      const parts = drawn({ leaf, swing } as Partial<Opening>);
      expect(parts.length).toBeGreaterThan(2);
      expect(new Set(parts.map((s) => s.id)).size).toBe(parts.length);
      for (const { id, shape } of parts) {
        if (shape.kind !== "prism") throw new Error(id);
        expect(shape.z1, id).toBeGreaterThan(shape.z0);
        const b = box([{ ...parts[0]!, shape }]);
        expect(b.x[1]! - b.x[0]!, id).toBeGreaterThan(0);
        expect(b.y[1]! - b.y[0]!, id).toBeGreaterThan(0);
      }
      expect(box(parts).z[1]).toBeLessThanOrEqual(2400);
    },
  );

  it("a sliding door hangs outside of the wall, on its side, and covers the hole", () => {
    const left = box(named(drawn({ leaf: "sliding", swing: "left" }), "leaf"));
    expect(left.y[0]).toBeGreaterThan(50);
    expect(left.x[0]).toBeLessThan(2000);
    expect(left.x[1]).toBeGreaterThan(2900);
    const right = box(named(drawn({ leaf: "sliding", swing: "right" }), "leaf"));
    expect(right.y[1]).toBeLessThan(-50);
  });

  it("the rail never goes past the wall", () => {
    const rail = box(named(drawn({ leaf: "sliding", offset: 200, hinge: "start" }), "rail"));
    expect(rail.x[0]).toBeGreaterThanOrEqual(0);
  });

  it("a strip curtain has more strips when it is wider, and one can see through", () => {
    const strips = (width: number) => named(drawn({ leaf: "strip", width }), "strip");
    expect(strips(1800).length).toBeGreaterThan(strips(900).length);
    expect(strips(900).every((s) => s.look === "glass")).toBe(true);
  });

  it("a cold room door is thick", () => {
    const leaf = box(named(drawn({ leaf: "cold_room" }), "leaf"));
    expect(leaf.y[1]! - leaf.y[0]!).toBeCloseTo(100);
  });
});
