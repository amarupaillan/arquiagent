import { describe, expect, it } from "vitest";

import { brightness, isRight, MIDDLE, nextExposure } from "../src/exposure.ts";

const grey = (value: number, pixels = 100): number[] =>
  Array.from({ length: pixels }, () => [value, value, value, 255]).flat();

describe("exposure", () => {
  it("measures what is seen, from black to white", () => {
    expect(brightness(grey(0))).toBe(0);
    expect(brightness(grey(255))).toBeCloseTo(1);
    expect(brightness([])).toBe(0);
  });

  it("does not count the lamps and the window", () => {
    expect(brightness([...grey(100, 95), ...grey(255, 5)])).toBeCloseTo(100 / 255);
  });

  it("opens in the dark, closes in the light, and stays where it is right", () => {
    expect(nextExposure(1, 0.2)).toBeGreaterThan(1);
    expect(nextExposure(1, 0.9)).toBeLessThan(1);
    expect(nextExposure(1, MIDDLE)).toBeCloseTo(1);
    expect(isRight(MIDDLE)).toBe(true);
    expect(isRight(0.2)).toBe(false);
  });

  it("arrives in a few steps from very dark and from very bright", () => {
    for (const start of [0.03, 15]) {
      let exposure = start;
      const seen = (): number => Math.min(1, (0.3 * exposure) ** (1 / 2.2));
      for (let i = 0; i < 12 && !isRight(seen()); i += 1) exposure = nextExposure(exposure, seen());
      expect(isRight(seen())).toBe(true);
    }
  });

  it("never goes out of range, even with a black picture", () => {
    let exposure = 1;
    for (let i = 0; i < 30; i += 1) exposure = nextExposure(exposure, 0);
    expect(exposure).toBeLessThanOrEqual(20);
  });
});
