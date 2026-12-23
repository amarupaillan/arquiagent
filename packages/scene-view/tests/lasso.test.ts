import { describe, expect, it } from "vitest";

import {
  type Candidate,
  goneAround,
  hullOf,
  insideShare,
  mostlyOn,
  placesIn,
  type Spot,
  within,
} from "../src/lasso.ts";

const p = (x: number, y: number): Spot => ({ x, y });
const square = [p(0, 0), p(100, 0), p(100, 100), p(0, 100)];
/** An L: the upper right corner is outside. */
const ell = [p(0, 0), p(50, 0), p(50, 50), p(100, 50), p(100, 100), p(0, 100)];
const thing = (id: string, type: string, inside: number, seen: number): Candidate => ({
  id,
  type,
  inside,
  seen,
});

describe("what a loop goes around", () => {
  it("a loop that bends inwards leaves its corner out", () => {
    expect(within(p(75, 25), ell)).toBe(false);
    expect(within(p(75, 75), ell)).toBe(true);
    expect(placesIn(ell).every((at) => !(at.x > 50 && at.y < 50))).toBe(true);
    const corner = hullOf([p(60, 5), p(95, 5), p(95, 40), p(60, 40)]);
    expect(insideShare(corner, ell)).toBeCloseTo(0);
    expect(insideShare(corner, square)).toBeCloseTo(1);
  });

  it("measures a diagonal piece by its own outline, in any direction of the loop", () => {
    const diamond = hullOf([p(100, 50), p(150, 100), p(100, 150), p(50, 100), p(100, 100)]);
    expect(diamond).toHaveLength(4);
    const half = [p(0, 0), p(100, 0), p(100, 200), p(0, 200)];
    expect(insideShare(diamond, half)).toBeCloseTo(0.5);
    expect(insideShare(diamond, half.toReversed())).toBeCloseTo(0.5);
  });

  it("takes the pieces and not the wall and the floor behind them", () => {
    const all = [
      thing("floor", "floor", 0.2, 40),
      thing("w1", "wall", 0.9, 30),
      thing("e1", "equipment", 0.95, 20),
      thing("e2", "equipment", 0.7, 10),
      thing("e3", "equipment", 0.4, 10),
    ];
    expect(goneAround(all)).toEqual(["e1", "e2"]);
    expect(goneAround(all.slice(0, 2))).toEqual(["w1"]);
  });

  it("does not take what is hidden behind another", () => {
    expect(goneAround([thing("e1", "equipment", 1, 0)])).toEqual([]);
  });

  it("a small loop is on the piece it shows, and on the floor only when it is nearly all of it", () => {
    const small = [thing("floor", "floor", 0, 50), thing("e1", "equipment", 0.1, 40)];
    expect(mostlyOn(small, 100)?.id).toBe("e1");
    expect(mostlyOn([thing("floor", "floor", 0, 50)], 100)).toBeUndefined();
    expect(mostlyOn([thing("floor", "floor", 0, 90)], 100)?.id).toBe("floor");
  });
});
