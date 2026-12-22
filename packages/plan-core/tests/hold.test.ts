import { describe, expect, it } from "vitest";

import { type Doc, holdOf } from "../src/index.ts";
import { fixture, pt } from "./helpers.ts";

const kitchen = (): Doc => fixture("cocina-simple");

describe("de dónde se toma una pieza", () => {
  it("un equipo, por su centro, con sus cuatro lados y su giro", () => {
    const hold = holdOf(kitchen(), "e1")!;
    expect(hold).toMatchObject({ rotation: 0, z: 0, turns: true });
    expect(hold.sides).toEqual([
      { dir: pt(1, 0), reach: 700 },
      { dir: pt(-1, 0), reach: 700 },
      { dir: pt(0, 1), reach: 350 },
      { dir: pt(0, -1), reach: 350 },
    ]);
  });
  it("girado, los lados giran con él", () => {
    const doc = kitchen();
    const { rotation, footprint } = doc.equipment.e2!;
    const hold = holdOf(doc, "e2")!;
    expect(hold.rotation).toBe(rotation);
    expect(hold.sides[0]?.reach).toBeCloseTo(footprint.w / 2, 6);
    expect(hold.sides[2]?.reach).toBeCloseTo(footprint.d / 2, 6);
  });
  it("un muro, de lado, y un vano, a lo largo de su muro", () => {
    const wall = holdOf(kitchen(), "w2")!;
    expect(wall).toMatchObject({ at: pt(5075, 2000), turns: false });
    expect(wall.sides.map(({ dir }) => Math.abs(dir.x))).toEqual([1, 1]);
    const window = holdOf(kitchen(), "v1")!;
    expect(window.sides.map(({ dir }) => Math.abs(dir.x))).toEqual([1, 1]);
    expect(window).not.toHaveProperty("rotation");
  });
  it("un recinto no se toma", () => {
    const doc = kitchen();
    expect(holdOf(doc, Object.keys(doc.spaces)[0] ?? "nada")).toBeNull();
  });
});
