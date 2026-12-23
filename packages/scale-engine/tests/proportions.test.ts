import type { ScanGeometry } from "@arquiagent/scan-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareProportions } from "../src/index.ts";
import { expectCode, kitchen } from "./kitchen.ts";

type Box = ScanGeometry["boxes"][number];
/** 900 x 800 x 1700 mm, with 10 mm of error. */
const oven = kitchen().boxes[0] as Box;
const sheet = (width_mm: number, depth_mm: number, height_mm: number) => ({
  width_mm,
  depth_mm,
  height_mm,
});

describe("AC-B6 proportions", () => {
  it("fits its own sheet, and one a few millimetres off", () => {
    expect(compareProportions(oven, sheet(900, 800, 1700))).toMatchObject({
      result: "fits",
      swapped: false,
    });
    expect(compareProportions(oven, sheet(910, 795, 1690)).result).toBe("fits");
  });

  it("fits with width and depth the other way round, and says so", () => {
    expect(compareProportions(oven, sheet(800, 900, 1700))).toMatchObject({
      result: "fits",
      swapped: true,
    });
  });

  it("does not fit another thing, whichever side is off", () => {
    expect(compareProportions(oven, sheet(900, 800, 1000)).result).toBe("differs");
    expect(compareProportions(oven, sheet(1300, 800, 1700)).result).toBe("differs");
    expect(compareProportions(oven, sheet(900, 500, 1700)).result).toBe("differs");
    // Lying down is not the same oven.
    expect(compareProportions(oven, sheet(1700, 800, 900)).result).toBe("differs");
    const { difference, allowed } = compareProportions(oven, sheet(900, 800, 1000));
    expect(difference).toBeGreaterThan(allowed);
  });

  it("cannot tell when the scan is too blurry", () => {
    const blurry = { ...oven, sigma: 0.08 };
    expect(compareProportions(blurry, sheet(900, 800, 1700)).result).toBe("unknown");
    // But nothing explains this one.
    expect(compareProportions(blurry, sheet(900, 800, 300)).result).toBe("differs");
  });

  it("does not depend on the scale", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 100, noNaN: true }), (k) => {
        const { width, depth, height, sigma } = oven;
        const other = {
          ...oven,
          width: width * k,
          depth: depth * k,
          height: height * k,
          sigma: sigma * k,
        };
        for (const product of [sheet(910, 795, 1690), sheet(900, 800, 1000)]) {
          const [a, b] = [compareProportions(oven, product), compareProportions(other, product)];
          expect(b.result).toBe(a.result);
          expect(b.difference).toBeCloseTo(a.difference, 9);
          expect(b.allowed).toBeCloseTo(a.allowed, 9);
        }
      }),
    );
  });

  it("AC-B10 refuses impossible sizes", () => {
    expectCode(() => compareProportions(oven, sheet(0, 800, 1700)), "INVALID_PRODUCT_SIZE");
    expectCode(() => compareProportions(oven, sheet(NaN, 800, 1700)), "INVALID_PRODUCT_SIZE");
    expectCode(
      () => compareProportions({ ...oven, width: 0 }, sheet(900, 800, 1700)),
      "INVALID_GEOMETRY",
    );
  });
});
