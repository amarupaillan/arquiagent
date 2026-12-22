import { describe, expect, it } from "vitest";
import { measure } from "../../src/engine/measure.ts";
import { L_ROOM, along, cut, prism, rect, solid, wall } from "./samples.ts";

const x = { x: 1, y: 0 };
const volume = (s: Parameters<typeof measure>[0]) => measure(s).volume;

// Every figure here is worked out by hand, so that the checker is itself checked.
describe("measure", () => {
  it("an L slab, either winding, with its centroid", () => {
    const m = measure(solid("a", prism(L_ROOM, 0, 100)));
    expect(m.volume).toBeCloseTo((5000 * 2000 + 3000 * 2000) * 100, 0);
    expect(m.centroid.x).toBeCloseTo((10e6 * 2500 + 6e6 * 1500) / 16e6, 6);
    expect(m.centroid.y).toBeCloseTo((10e6 * 1000 + 6e6 * 3000) / 16e6, 6);
    expect(volume(solid("a", prism([...L_ROOM].reverse(), 0, 100)))).toBeCloseTo(m.volume, 0);
  });

  it("a wall with overlapping and out-of-range openings", () => {
    const w = wall("w", { x: 0, y: 0 }, { x: 3000, y: 0 }, 100, 2400, [
      cut("a", 500, 1500, 0, 2000),
      cut("b", 1000, 2000, 1000, 2000),
      cut("c", 2900, 9000, 2300, 9000),
    ]);
    const removed = 1000 * 2000 + 500 * 1000 + 100 * 100;
    expect(volume(w)).toBeCloseTo((3000 * 2400 - removed) * 100, 0);
  });

  it("a gabled slab and a wall that ends in a point", () => {
    const top = along({ x: 0, y: 0 }, x, [0, 0], [1000, 1000], [2000, 0]);
    expect(volume(solid("a", prism(rect(0, 0, 2000, 10), 0, 1000, { top })))).toBeCloseTo(1e7, 0);
    const bottom = along({ x: 0, y: 0 }, x, [0, 0], [1000, 900], [2000, 0]);
    expect(volume(solid("a", prism(rect(0, 0, 2000, 10), 0, 1000, { top, bottom })))).toBeCloseTo(
      1e6,
      0,
    );
  });

  it("a top that would rise over z1 is held at z1", () => {
    const top = along({ x: 0, y: 0 }, x, [0, 0], [1000, 1000]);
    // Triangle up to 500, then flat.
    expect(volume(solid("a", prism(rect(0, 0, 1000, 1), 0, 500, { top })))).toBeCloseTo(
      125_000 + 250_000,
      3,
    );
  });

  it("worked lower edges", () => {
    const base = 1000 * 500 * 300;
    const chamfer = { edges: [0], size: 40, kind: "chamfer" as const };
    expect(
      volume(solid("a", prism(rect(0, 0, 1000, 500), 0, 300, { bevel: chamfer }))),
    ).toBeCloseTo(base - (40 * 40 * 1000) / 2, 2);
    const lost =
      base -
      volume(
        solid("a", prism(rect(0, 0, 1000, 500), 0, 300, { bevel: { ...chamfer, kind: "round" } })),
      );
    expect(lost / 1000).toBeGreaterThan(40 * 40 * (1 - Math.PI / 4));
    expect(lost / 1000).toBeLessThan(40 * 40 * (1 - Math.PI / 4) * 1.05);
  });

  it("a frustum and an extrusion", () => {
    const tube = solid("t", {
      kind: "tube",
      from: { x: 0, y: 0, z: 0 },
      to: { x: 0, y: 0, z: 300 },
      r0: 10,
      r1: 20,
    });
    expect(volume(tube) / ((Math.PI * 300 * (100 + 200 + 400)) / 3)).toBeCloseTo(1, 2);
    const m = measure(
      solid("e", {
        kind: "extrusion",
        section: [
          { s: 0, z: 0 },
          { s: 30, z: 0 },
          { s: 0, z: 30 },
        ],
        from: { x: 0, y: 0, z: 100 },
        to: { x: 10, y: 0, z: 100 },
      }),
    );
    expect(m.volume).toBeCloseTo(4500, 6);
    // Walking to +x with y down, the right hand is +y.
    expect(m.centroid.y).toBeCloseTo(10, 6);
    expect(m.min).toEqual({ x: 0, y: 0, z: 100 });
    expect(m.max).toEqual({ x: 10, y: 30, z: 130 });
  });
});
