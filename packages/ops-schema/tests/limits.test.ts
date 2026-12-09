import { describe, expect, it } from "vitest";

import { LIMITS } from "../src/index.ts";

type Range = { readonly min: number; readonly max: number };

const isRange = (value: unknown): value is Range =>
  typeof value === "object" && value !== null && "min" in value && "max" in value;

describe("LIMITS", () => {
  it("fija el espesor mínimo de muro en 10 mm", () => {
    expect(LIMITS.wallThicknessMm.min).toBe(10);
  });

  it("fija el ancho máximo de vano en 6000 mm", () => {
    expect(LIMITS.openingWidthMm.max).toBe(6000);
  });

  it("fija el límite de coordenadas en ±1 km", () => {
    expect(LIMITS.coordAbsMm).toBe(1_000_000);
  });

  it("tiene mínimos menores que máximos en todos los rangos", () => {
    const ranges: Range[] = Object.values<unknown>(LIMITS).flatMap((value) =>
      isRange(value) ? [value] : [],
    );
    expect(ranges.length).toBeGreaterThan(5);
    for (const range of ranges) {
      expect(range.min).toBeLessThan(range.max);
    }
  });
});
