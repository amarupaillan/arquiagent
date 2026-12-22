import { describe, expect, it } from "vitest";

import { type Look, screenBox } from "../src/screen.ts";

const at = (x: number, y: number, z: number) => ({ x, y, z });
/** Standing 10 m in front, looking at the origin: with 90 degrees, 10 m are half the height. */
const look: Look = { position: at(0, 0, 10), target: at(0, 0, 0), fov_deg: 90, width: 800, height: 600 }; // prettier-ignore

describe("where a piece is on the screen", () => {
  it("is measured from the top left", () => {
    const flat = { min: at(1, 2, 0), max: at(3, 4, 0) };
    const box = screenBox(flat, look);
    expect(box?.left).toBeCloseTo(430);
    expect(box?.width).toBeCloseTo(60);
    expect(box?.top).toBeCloseTo(180);
    expect(box?.height).toBeCloseTo(60);
  });

  it("is cut at the borders of the view", () => {
    const wide = { min: at(-100, -1, 0), max: at(0, 1, 0) };
    expect(screenBox(wide, look)).toMatchObject({ left: 0, width: 400 });
  });

  it("is nothing when the piece is to a side or behind", () => {
    expect(screenBox({ min: at(30, 0, 0), max: at(31, 1, 1) }, look)).toBeNull();
    expect(screenBox({ min: at(-1, -1, 12), max: at(1, 1, 14) }, look)).toBeNull();
  });

  it("counts what is in front of a wall that goes past the person", () => {
    const wall = { min: at(2, -1.6, -5), max: at(2.1, 1, 15) };
    const box = screenBox(wall, look);
    expect(box?.left).toBeGreaterThan(400);
    expect((box?.left ?? 0) + (box?.width ?? 0)).toBe(800);
  });

  it("works looking straight down", () => {
    const down: Look = { ...look, position: at(0, 10, 0) };
    const box = screenBox({ min: at(1, 0, 1), max: at(2, 0, 2) }, down);
    expect(box?.left).toBeCloseTo(430);
    expect(box?.top).toBeCloseTo(330);
  });
});
