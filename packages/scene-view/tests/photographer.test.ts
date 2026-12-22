import { describe, expect, it } from "vitest";

import { EYE, fovOf, type Room, shotsOf, type Thing } from "../src/photographer.ts";

const room = (w: number, d: number): Room => ({
  name: "Cocina",
  floor: 0,
  height: 2.6,
  outline: [
    { x: 0, z: 0 },
    { x: w, z: 0 },
    { x: w, z: d },
    { x: 0, z: d },
  ],
});
const thing = (x: number, z: number, w: number, d: number, top: number): Thing => ({
  min: { x, y: 0, z },
  max: { x: x + w, y: top, z: z + d },
});

describe("lenses", () => {
  it("measures the angle on the long side of a 36 mm frame, as a photographer does", () => {
    const wide = 1.5;
    // 24 mm: 73.7° across, 53.1° up and down.
    expect(fovOf(24, wide)).toBeCloseTo(53.13, 1);
    expect(fovOf(35, wide)).toBeCloseTo(37.85, 1);
    // Upright, the long side is the vertical one.
    expect(fovOf(24, 1 / wide)).toBeCloseTo(73.74, 1);
  });
});

describe("where a photographer would stand", () => {
  const kitchen = room(5.2, 3.8);
  const things = [
    thing(0, 0, 4, 0.7, 0.9),
    thing(4.4, 0, 0.8, 0.8, 2),
    thing(1.5, 1.8, 2, 0.8, 0.9),
  ];
  const shots = shotsOf([kitchen], things);

  it("offers several views of the biggest room, wide first and a closer one", () => {
    expect(shots.map((s) => s.name)).toEqual(["Vista general", "Desde el otro lado", "Más cerca"]);
    expect(shots.map((s) => s.lens)).toEqual([24, 24, 35]);
  });

  it("stands at eye height and level, so that walls are straight", () => {
    for (const { position, target } of shots) {
      expect(position.y).toBeCloseTo(EYE);
      expect(target.y).toBeCloseTo(position.y);
    }
  });

  it("stands inside the room, and never inside a piece", () => {
    for (const { position: p } of shots) {
      expect(p.x).toBeGreaterThan(0.2);
      expect(p.x).toBeLessThan(5);
      expect(p.z).toBeGreaterThan(0.2);
      expect(p.z).toBeLessThan(3.6);
      for (const { min, max } of things) {
        const within = p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z;
        expect(within).toBe(false);
      }
    }
  });

  it("looks from two different places", () => {
    const [one, other] = shots as [(typeof shots)[0], (typeof shots)[0]];
    const apart = Math.hypot(one.position.x - other.position.x, one.position.z - other.position.z);
    expect(apart).toBeGreaterThan(1.5);
  });

  it("lowers the camera under a low ceiling", () => {
    const [shot] = shotsOf([{ ...kitchen, height: 1.8 }], []);
    expect(shot?.position.y).toBeLessThan(1.4);
  });

  it("names the room when there are several", () => {
    const store = { ...room(2, 2), name: "Bodega" };
    expect(shotsOf([kitchen, store], things).map((s) => s.name)).toEqual([
      "Cocina",
      "Cocina, desde el otro lado",
      "Cocina, más cerca",
      "Bodega",
    ]);
  });

  it("still gives a view when the room is full, and none without rooms", () => {
    expect(shotsOf([room(2, 2)], [thing(0, 0, 2, 2, 0.9)]).length).toBeGreaterThan(0);
    expect(shotsOf([], [])).toEqual([]);
  });
});
