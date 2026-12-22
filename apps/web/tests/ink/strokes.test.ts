import { describe, expect, it } from "vitest";

import { clipConvex, convexHull, polygonArea, signedDistance } from "../../lib/ink/geometry";
import {
  boundsOf,
  groupStrokes,
  type InkPoint,
  invert,
  type Matrix,
  planToScreen,
  pxPerMm,
  resample,
  screenToPlan,
  simplify,
  type Stroke,
} from "../../lib/ink/strokes";

const pts = (list: Array<[number, number]>, t0 = 0): InkPoint[] =>
  list.map(([x, y], index) => ({ x, y, p: 0.5, t: t0 + index * 10 }));
const stroke = (id: string, list: Array<[number, number]>, t0 = 0): Stroke => ({
  id,
  pointer: "pen",
  points: pts(list, t0),
});

describe("screen and plan", () => {
  // Plano a 0,1 px por mm, corrido y girado 90°.
  const turned: Matrix = { a: 0, b: 0.1, c: -0.1, d: 0, e: 300, f: 40 };

  it("goes to the plan and back through the SVG matrix, rotation included", () => {
    const plan = screenToPlan(turned, { x: 250, y: 140 });
    expect(plan.x).toBeCloseTo(1000);
    expect(plan.y).toBeCloseTo(500);
    const back = planToScreen(turned, plan);
    expect(back.x).toBeCloseTo(250);
    expect(back.y).toBeCloseTo(140);
  });

  it("measures the zoom whatever the rotation", () => {
    expect(pxPerMm(turned)).toBeCloseTo(0.1);
  });

  it("has no inverse for a plan that is not visible", () => {
    expect(invert({ a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 })).toBeNull();
  });
});

describe("simplify", () => {
  it("drops the points of a straight run and keeps the corner", () => {
    const line = pts([
      [0, 0],
      [50, 1],
      [100, 0],
      [100, 50],
      [100, 100],
    ]);
    expect(simplify(line, 5).map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [100, 0],
      [100, 100],
    ]);
  });

  it("does not blow the stack with a very long stroke", () => {
    const long = Array.from({ length: 60_000 }, (_, i) => ({ x: i, y: (i % 2) * 20, p: 1, t: i }));
    expect(simplify(long, 5).length).toBeGreaterThan(1000);
  }, 30_000);
});

describe("resample", () => {
  it("leaves the points evenly spaced and keeps both ends", () => {
    const even = resample(
      pts([
        [0, 0],
        [3, 0],
        [100, 0],
      ]),
      10,
    );
    expect(even).toHaveLength(11);
    expect(even[0]).toMatchObject({ x: 0, y: 0 });
    expect(even.at(-1)).toMatchObject({ x: 100, y: 0 });
    expect(even[4]?.x).toBeCloseTo(40);
  });
});

describe("geometry", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  it("clips one convex shape with another", () => {
    const moved = square.map((p) => ({ x: p.x + 50, y: p.y + 50 }));
    expect(Math.abs(polygonArea(clipConvex(square, moved)))).toBeCloseTo(2500);
    expect(Math.abs(polygonArea(clipConvex(square, [...moved].reverse())))).toBeCloseTo(2500);
  });

  it("is negative inside and positive outside", () => {
    expect(signedDistance({ x: 50, y: 90 }, square)).toBeCloseTo(-10);
    expect(signedDistance({ x: 50, y: 130 }, square)).toBeCloseTo(30);
  });

  it("wraps the points in a hull", () => {
    expect(convexHull([...square, { x: 50, y: 50 }])).toHaveLength(4);
  });
});

describe("groupStrokes", () => {
  const options = { pxPerMm: 0.1 };
  const bar = (id: string, x: number, t0: number): Stroke =>
    stroke(
      id,
      [
        [x, 0],
        [x + 400, 400],
      ],
      t0,
    );

  it("joins two bars of the same cross", () => {
    const other = stroke(
      "b",
      [
        [400, 0],
        [0, 400],
      ],
      600,
    );
    expect(groupStrokes([bar("a", 0, 0), other], options).map((g) => g.length)).toEqual([2]);
  });

  it("separates what is far apart, and what came much later", () => {
    expect(groupStrokes([bar("a", 0, 0), bar("b", 3000, 300)], options)).toHaveLength(2);
    expect(groupStrokes([bar("a", 0, 0), bar("b", 10, 2000)], options)).toHaveLength(2);
  });

  it("does not join a mark inside a big circle that never touches it", () => {
    const ring = stroke(
      "a",
      Array.from({ length: 40 }, (_, i): [number, number] => [
        2000 * Math.cos((i / 39) * 2 * Math.PI),
        2000 * Math.sin((i / 39) * 2 * Math.PI),
      ]),
    );
    expect(groupStrokes([ring, bar("b", -200, 700)], options)).toHaveLength(2);
  });

  it("gives the box of the ink", () => {
    expect(boundsOf([bar("a", 0, 0), bar("b", 3000, 0)])).toEqual({
      min_x: 0,
      min_y: 0,
      max_x: 3400,
      max_y: 400,
    });
  });
});
