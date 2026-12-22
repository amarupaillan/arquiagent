import { describe, expect, it } from "vitest";

import { Fingers, type Touch } from "../src/fingers.ts";

const at = (id: number, x: number, y = 0, more: Partial<Touch> = {}): Touch => ({
  id,
  type: "touch",
  x,
  y,
  time: 0,
  ...more,
});
const pen = (x: number, time = 0): Touch => at(9, x, 0, { type: "pen", time });

describe("fingers", () => {
  it("a tap that trembles is still a tap, and does not move the view", () => {
    const f = new Fingers();
    f.start(at(1, 100));
    expect(f.move(at(1, 105))).toBeUndefined();
    expect(f.end(at(1, 105))).toBe(true);
  });

  it("one finger turns, with the second button it slides, two pinch", () => {
    const f = new Fingers();
    f.start(at(1, 100));
    expect(f.move(at(1, 120, 5))).toEqual({ kind: "turn", dx: 20, dy: 5 });
    expect(f.move(at(1, 130, 5, { slide: true }))).toEqual({ kind: "slide", dx: 10, dy: 0 });
    f.start(at(2, 230, 5));
    expect(f.move(at(2, 330, 5))).toEqual({ kind: "pinch", dx: 50, dy: 0, scale: 2 });
    expect(f.end(at(2, 330, 5))).toBe(false);
    expect(f.end(at(1, 130, 5))).toBe(false);
  });

  it("the pencil picks although the hand was already on the glass", () => {
    const f = new Fingers();
    f.start(at(1, 300, 300));
    f.start(pen(100));
    expect(f.move(at(1, 360, 300))).toBeUndefined();
    expect(f.end(pen(101))).toBe(true);
    expect(f.end(at(1, 360, 300))).toBe(false);
  });

  it("the hand does nothing while the pencil writes, nor right after", () => {
    const f = new Fingers();
    f.start(pen(100));
    expect(f.move(pen(200))).toBeUndefined();
    f.start(at(1, 300));
    expect(f.move(at(1, 400))).toBeUndefined();
    expect(f.end(pen(200, 1000))).toBe(false);
    f.start(at(2, 300, 0, { time: 1200 }));
    expect(f.move(at(2, 400, 0, { time: 1210 }))).toBeUndefined();
    f.start(at(3, 300, 0, { time: 2000 }));
    expect(f.move(at(3, 400, 0, { time: 2010 }))).toMatchObject({ kind: "turn" });
  });

  it("a cancelled touch picks nothing", () => {
    const f = new Fingers();
    f.start(at(1, 100));
    expect(f.end(at(1, 100), true)).toBe(false);
  });

  it("what is held goes with the finger or the pencil instead of turning the view", () => {
    for (const type of ["touch", "pen", "mouse"]) {
      const f = new Fingers();
      f.start(at(1, 100, 0, { type }), true);
      expect(f.move(at(1, 104, 0, { type }))).toBeUndefined();
      expect(f.move(at(1, 140, 7, { type }))).toEqual({ kind: "carry", x: 140, y: 7 });
      expect(f.held).toBe(1);
      expect(f.end(at(1, 140, 7, { type }))).toBe(false);
      expect(f.held).toBeUndefined();
    }
  });

  it("holding something without moving it is a tap", () => {
    const f = new Fingers();
    f.start(at(1, 100), true);
    expect(f.end(at(1, 103))).toBe(true);
  });

  it("a second finger lets go of what was held, and the two pinch", () => {
    const f = new Fingers();
    f.start(at(1, 100), true);
    f.move(at(1, 140));
    f.start(at(2, 240), true);
    expect(f.held).toBeUndefined();
    expect(f.move(at(2, 340))).toMatchObject({ kind: "pinch" });
  });

  it("the hand on the glass does not take away what the pencil holds, and the pencil takes over a finger", () => {
    const f = new Fingers();
    f.start(pen(100), true);
    f.start(at(2, 300), true);
    expect(f.held).toBe(9);
    expect(f.move(pen(160))).toEqual({ kind: "carry", x: 160, y: 0 });
    const g = new Fingers();
    g.start(at(1, 100), true);
    g.start(pen(200), false);
    expect(g.held).toBeUndefined();
  });

  it("letting go on request leaves the finger doing nothing until it is lifted", () => {
    const f = new Fingers();
    f.start(at(1, 100), true);
    f.move(at(1, 140));
    f.release();
    expect(f.held).toBeUndefined();
    expect(f.move(at(1, 200))).toBeUndefined();
    expect(f.end(at(1, 200))).toBe(false);
  });

  it("letting go twice does not give the view back to that finger", () => {
    const f = new Fingers();
    f.start(at(1, 100), true);
    f.move(at(1, 140));
    f.release();
    f.release();
    expect(f.move(at(1, 200))).toBeUndefined();
  });

  it("while a control on top is used, the hand on the glass does nothing", () => {
    const f = new Fingers();
    f.start(at(1, 100));
    f.rest(true);
    expect(f.move(at(1, 200))).toBeUndefined();
    f.start(at(2, 100));
    expect(f.move(at(2, 200))).toBeUndefined();
    f.rest(false);
    expect(f.move(at(2, 300))).toBeUndefined();
    f.start(at(3, 100));
    expect(f.move(at(3, 200))).toMatchObject({ kind: "turn" });
  });
});
