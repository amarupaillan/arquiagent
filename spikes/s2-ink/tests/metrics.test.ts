import { describe, expect, it } from "vitest";

import { FrameCounter, summarize } from "../lib/metrics";
import { PLAN_BOUNDS, PLAN_EQUIPMENT, PLAN_GAPS, PLAN_WALLS } from "../lib/plan";

describe("FrameCounter", () => {
  it("reports about 60 fps for 60 Hz frame timestamps", () => {
    const fc = new FrameCounter(1000);
    let rate = 0;
    for (let i = 0; i <= 120; i += 1) rate = fc.tick(i * (1000 / 60));
    expect(rate).toBeGreaterThan(59);
    expect(rate).toBeLessThan(61);
  });

  it("returns 0 with fewer than two frames", () => {
    const fc = new FrameCounter();
    expect(fc.tick(0)).toBe(0);
  });

  it("drops frames that fell out of the window", () => {
    const fc = new FrameCounter(1000);
    fc.tick(0);
    fc.tick(100);
    // Long pause: only the newest frame remains inside the window.
    expect(fc.tick(5000)).toBe(0);
    expect(fc.rate).toBe(0);
  });
});

describe("summarize", () => {
  it("returns null for no samples", () => {
    expect(summarize([])).toBeNull();
  });

  it("computes mean, min, max and median for odd and even counts", () => {
    expect(summarize([3, 1, 2])).toEqual({ count: 3, mean: 2, min: 1, max: 3, p50: 2 });
    expect(summarize([4, 1, 2, 3])).toEqual({ count: 4, mean: 2.5, min: 1, max: 4, p50: 2.5 });
  });
});

describe("test plan geometry", () => {
  const inside = (x: number, y: number) =>
    x >= PLAN_BOUNDS.minX && x <= PLAN_BOUNDS.maxX && y >= PLAN_BOUNDS.minY && y <= PLAN_BOUNDS.maxY;

  it("keeps walls, gaps and equipment inside the plan bounds", () => {
    for (const w of PLAN_WALLS) {
      expect(inside(w.x1, w.y1)).toBe(true);
      expect(inside(w.x2, w.y2)).toBe(true);
    }
    for (const g of PLAN_GAPS) expect(inside(g.x, g.y)).toBe(true);
    for (const e of PLAN_EQUIPMENT) {
      expect(inside(e.x, e.y)).toBe(true);
      expect(inside(e.x + e.w, e.y + e.d)).toBe(true);
    }
  });

  it("uses unique ids for walls and equipment", () => {
    const ids = [...PLAN_WALLS.map((w) => w.id), ...PLAN_EQUIPMENT.map((e) => e.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
