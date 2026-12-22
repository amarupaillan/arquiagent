import { describe, expect, it } from "vitest";

import { inside } from "../../components/plan/geometry";
import { middleOut } from "../../components/plan/place/middle";

const corners = (points: Array<[number, number]>) => points.map(([x, y]) => ({ x, y }));

describe("dónde poner un equipo sin apuntar", () => {
  it("parte por el medio y sigue hacia afuera", () => {
    const room = corners([
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ]);
    const points = middleOut(room);
    expect(points[0]).toEqual({ x: 2000, y: 1500 });
    expect(points.length).toBeGreaterThan(100);
  });

  it("en un recinto en L nunca propone un lugar de afuera", () => {
    const room = corners([
      [0, 0],
      [6000, 0],
      [6000, 1500],
      [1500, 1500],
      [1500, 6000],
      [0, 6000],
    ]);
    const points = middleOut(room);
    expect(points.length).toBeGreaterThan(20);
    expect(points.every((p) => inside(p, room))).toBe(true);
  });
});
