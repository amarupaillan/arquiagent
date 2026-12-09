import { describe, expect, it } from "vitest";

import { InkSession, outlineOf, type InkPoint } from "../lib/strokes";

function pt(x: number, y: number, t = 0): InkPoint {
  return { x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t };
}

describe("InkSession", () => {
  it("commits a stroke on end with its raw points and coalesced count", () => {
    const s = new InkSession();
    s.begin(pt(0, 0));
    s.append([pt(10, 0), pt(20, 0)], { coalesced: 2 });
    const stroke = s.end();
    expect(stroke?.points.length).toBe(3);
    expect(stroke?.coalescedCount).toBe(2);
    expect(s.strokes.length).toBe(1);
    expect(s.livePoints).toBeNull();
  });

  it("cancel discards the in-progress stroke and counts it", () => {
    const s = new InkSession();
    s.begin(pt(0, 0));
    s.append([pt(5, 5)], { coalesced: 0 });
    s.cancel();
    expect(s.strokes.length).toBe(0);
    expect(s.livePoints).toBeNull();
    expect(s.cancelled).toBe(1);
  });

  it("cancel with no active stroke changes nothing", () => {
    const s = new InkSession();
    s.cancel();
    expect(s.cancelled).toBe(0);
  });

  it("begin while a stroke is live cancels the previous one", () => {
    const s = new InkSession();
    s.begin(pt(0, 0));
    s.begin(pt(100, 100));
    s.end();
    expect(s.strokes.length).toBe(1);
    expect(s.cancelled).toBe(1);
  });

  it("end without begin returns null", () => {
    expect(new InkSession().end()).toBeNull();
  });

  it("undo removes the last committed stroke and counts it", () => {
    const s = new InkSession();
    s.begin(pt(0, 0));
    s.end();
    s.begin(pt(1, 1));
    s.end();
    expect(s.strokes.length).toBe(2);
    const removed = s.undo();
    expect(removed?.id).toBe(2);
    expect(s.strokes.length).toBe(1);
    expect(s.undone).toBe(1);
  });

  it("undo on an empty session is a no-op", () => {
    const s = new InkSession();
    expect(s.undo()).toBeUndefined();
    expect(s.undone).toBe(0);
  });
});

describe("outlineOf", () => {
  it("builds a closed polygon with finite coordinates for a multi-point stroke", () => {
    const points = [pt(0, 0), pt(100, 40), pt(200, 0), pt(300, 60)];
    const outline = outlineOf(points);
    expect(outline.length).toBeGreaterThan(4);
    for (const [x, y] of outline) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});
