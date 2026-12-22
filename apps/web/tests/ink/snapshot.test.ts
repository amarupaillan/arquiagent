import { describe, expect, it } from "vitest";

import { snapshotFrame, toSnapshotSvg } from "../../lib/ink/snapshot";
import type { Stroke } from "../../lib/ink/strokes";

const stroke = (list: Array<[number, number]>): Stroke => ({
  id: "a",
  pointer: "pen",
  points: list.map(([x, y], i) => ({ x, y, p: 0.5, t: i })),
});
const mark = stroke([
  [1000, 1000],
  [2000, 1500],
]);

describe("snapshotFrame", () => {
  it("leaves room around the ink and never passes 1000 px", () => {
    const frame = snapshotFrame([mark], 0.1);
    expect(frame.x).toBeLessThan(1000 - 500);
    expect(frame.x + frame.w).toBeGreaterThan(2000 + 500);
    expect(Math.max(frame.width, frame.height)).toBeLessThanOrEqual(1000);
    expect(frame.width / frame.height).toBeCloseTo(frame.w / frame.h, 1);
  });

  it("keeps a huge drawing under the limit and a dot visible", () => {
    const huge = snapshotFrame(
      [
        stroke([
          [-900_000, 0],
          [900_000, 10],
        ]),
      ],
      0.1,
    );
    expect(Math.max(huge.width, huge.height)).toBeLessThanOrEqual(1000);
    expect(Math.min(huge.width, huge.height)).toBeGreaterThanOrEqual(1);
    const dot = snapshotFrame([stroke([[5, 5]])], 0.1);
    expect(dot.w).toBeGreaterThan(1000);
  });
});

describe("toSnapshotSvg", () => {
  const svg = toSnapshotSvg({
    plan: '<polygon points="0,0 1,0 1,1" stroke="var(--ink)"/>',
    strokes: [mark],
    pxPerMm: 0.1,
    colours: { "--ink": "#17222a", "--redline": "#b3372b", "--bad": 'x"><script>' },
  });

  it("draws the plan with the ink on top, cropped to the frame", () => {
    const frame = snapshotFrame([mark], 0.1);
    expect(svg).toContain(`viewBox="${frame.x} ${frame.y} ${frame.w} ${frame.h}"`);
    expect(svg.indexOf("<polygon")).toBeLessThan(svg.indexOf("1000,1000 2000,1500"));
  });

  it("carries the colours with it, because an image cannot see the page styles", () => {
    expect(svg).toContain("--ink:#17222a");
    expect(svg).not.toContain("<script>");
  });
});
