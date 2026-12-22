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
});
