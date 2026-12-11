import { describe, expect, it } from "vitest";

import {
  MAX_SCALE,
  MIN_SCALE,
  canvasMatrix,
  fitView,
  pinchUpdate,
  planToScreen,
  screenToPlan,
  svgTransform,
  zoomAt,
  type View,
} from "../lib/view";
import { PLAN_BOUNDS } from "../lib/plan";

const view: View = { scale: 0.37, tx: 120, ty: -45 };

function near(a: number, b: number, eps = 1e-9): void {
  expect(Math.abs(a - b)).toBeLessThan(eps);
}

describe("view transform", () => {
  it("screenToPlan inverts planToScreen", () => {
    const s = planToScreen(view, 4321, 987);
    const p = screenToPlan(view, s.x, s.y);
    near(p.x, 4321);
    near(p.y, 987);
  });

  it("zoomAt keeps the anchor point fixed on the plan", () => {
    const anchor = { x: 300, y: 210 };
    const before = screenToPlan(view, anchor.x, anchor.y);
    const zoomed = zoomAt(view, 2.5, anchor.x, anchor.y);
    const after = screenToPlan(zoomed, anchor.x, anchor.y);
    near(after.x, before.x);
    near(after.y, before.y);
    expect(zoomed.scale).toBeCloseTo(view.scale * 2.5, 9);
  });

  it("clamps zoom to the allowed range", () => {
    expect(zoomAt(view, 1e6, 0, 0).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, 1e-6, 0, 0).scale).toBe(MIN_SCALE);
  });

  it("pinch with unchanged fingers is the identity", () => {
    const g = { mid: { x: 200, y: 150 }, dist: 90 };
    const next = pinchUpdate(view, g, g);
    expect(next).toEqual(view);
  });

  it("pinch doubling the finger distance doubles the scale around the midpoint", () => {
    const mid = { x: 200, y: 150 };
    const next = pinchUpdate(view, { mid, dist: 90 }, { mid, dist: 180 });
    expect(next.scale).toBeCloseTo(view.scale * 2, 9);
    const before = screenToPlan(view, mid.x, mid.y);
    const after = screenToPlan(next, mid.x, mid.y);
    near(after.x, before.x);
    near(after.y, before.y);
  });

  it("fitView puts the whole plan inside the viewport with margin", () => {
    const vw = 1024;
    const vh = 768;
    const margin = 48;
    const f = fitView(PLAN_BOUNDS, vw, vh, margin);
    const topLeft = planToScreen(f, PLAN_BOUNDS.minX, PLAN_BOUNDS.minY);
    const bottomRight = planToScreen(f, PLAN_BOUNDS.maxX, PLAN_BOUNDS.maxY);
    expect(topLeft.x).toBeGreaterThanOrEqual(margin - 1e-6);
    expect(topLeft.y).toBeGreaterThanOrEqual(margin - 1e-6);
    expect(bottomRight.x).toBeLessThanOrEqual(vw - margin + 1e-6);
    expect(bottomRight.y).toBeLessThanOrEqual(vh - margin + 1e-6);
  });
});

describe("ink and plan alignment", () => {
  it("SVG group transform and canvas matrix encode the same mapping", () => {
    const m = svgTransform(view).match(/matrix\(([^)]+)\)/);
    expect(m).not.toBeNull();
    const [a, b, c, d, e, f] = (m?.[1] ?? "").split(/\s+/).map(Number);
    expect([a, b, c, d, e, f]).toEqual([view.scale, 0, 0, view.scale, view.tx, view.ty]);

    // With devicePixelRatio 2 the canvas backing store is 2x; CSS-space mapping must still match.
    const [ca, cb, cc, cd, ce, cf] = canvasMatrix(view, 2);
    expect([ca / 2, cb, cc, cd / 2, ce / 2, cf / 2]).toEqual([a, b, c, d, e, f]);
  });

  it("a plan point lands on the same CSS pixel through either layer", () => {
    const p = { x: 6100, y: 3200 };
    const css = planToScreen(view, p.x, p.y);
    const [ca, cb, cc, cd, ce, cf] = canvasMatrix(view, 1);
    const viaCanvas = { x: ca * p.x + cc * p.y + ce, y: cb * p.x + cd * p.y + cf };
    near(viaCanvas.x, css.x);
    near(viaCanvas.y, css.y);
  });
});
