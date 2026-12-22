import fc from "fast-check";
import { expect, it } from "vitest";

import { insidePolygon, isSimple, polygonArea } from "../src/polygon.ts";
import { subtract } from "../src/subtract.ts";
import type { Vec2 } from "../src/types.ts";

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const total = (rings: readonly Vec2[][]): number => rings.reduce((s, r) => s + polygonArea(r), 0);
const ROOM = rect(0, 0, 4000, 3000);

it.each<[string, Vec2[], number, number]>([
  ["a corner leaves an L", rect(0, 0, 1000, 1000), 1, 1e6],
  ["a band across leaves two rooms", rect(1000, -10, 2000, 3010), 2, 3e6],
  ["a hole in the middle leaves two halves", rect(1000, 1000, 2000, 2000), 2, 1e6],
  ["all of it leaves nothing", rect(-10, -10, 5000, 5000), 0, 12e6],
  ["outside leaves it whole", rect(5000, 0, 6000, 1000), 1, 0],
])("%s", (_, hole, count, gone) => {
  const rest = subtract(ROOM, [hole]);
  expect(rest).toHaveLength(count);
  expect(total(rest)).toBeCloseTo(12e6 - gone, 0);
  expect(rest.every(isSimple)).toBe(true);
});

const L = [...ROOM.slice(0, 2), { x: 4000, y: 1400 }, { x: 2200, y: 1400 }, { x: 2200, y: 3000 }, { x: 0, y: 3000 }]; // prettier-ignore
const turned = (x: number, y: number, w: number, d: number, turn: number): Vec2[] => {
  const [c, s] = [Math.cos(turn / 57), Math.sin(turn / 57)];
  return rect(0, 0, w, d).map((p) => ({ x: x + p.x * c - p.y * s, y: y + p.x * s + p.y * c }));
};

it("a zone that touches the outline with one corner leaves outlines that do not touch themselves", () => {
  const hole = turned(2500, 0, 201, 1302, 28);
  const rest = subtract(L, [hole]);
  expect(rest.every(isSimple)).toBe(true);
  expect(total(rest)).toBeCloseTo(polygonArea(L) - 201 * 1302, -1);
});

it("a sliver in a corner does not take the rest of the room with it", () => {
  const rest = subtract(L, [turned(1000, 2359, 1144, 958, 21)]);
  expect(rest.some((r) => insidePolygon({ x: 37, y: 41 }, r))).toBe(true);
  expect(rest.some((r) => insidePolygon({ x: 3900, y: 700 }, r))).toBe(true);
});

it("covers exactly what is in the room and not in the zones", () => {
  const n = (min: number, max: number) => fc.integer({ min, max });
  const zone = fc.tuple(n(-500, 3500), n(-500, 2500), n(200, 3000), n(200, 3000), n(0, 80));
  fc.assert(
    fc.property(fc.array(zone, { minLength: 1, maxLength: 3 }), (zones) => {
      const holes = zones.map((z) => turned(...z));
      const l = L;
      const rest = subtract(l, holes);
      for (let x = 37; x < 4000; x += 171) {
        for (let y = 41; y < 3000; y += 173) {
          const p = { x, y };
          const wanted = insidePolygon(p, l) && !holes.some((h) => insidePolygon(p, h)) ? 1 : 0;
          const edge = [l, ...holes].some((r) => near(p, r));
          if (!edge)
            expect(rest.filter((r) => insidePolygon(p, r)).length, `${x},${y}`).toBe(wanted);
        }
      }
    }),
    { numRuns: 300 },
  );
}, 30_000);

const near = (p: Vec2, ring: readonly Vec2[]): boolean =>
  ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length] as Vec2;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / l < 12;
  });
