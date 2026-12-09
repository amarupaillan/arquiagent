import { describe, expect, it } from "vitest";

import { calibrationFromPoints } from "../lib/projects/calibration";

const base = { p1: { x: 100, y: 100 }, p2: { x: 400, y: 100 } };

describe("calibrationFromPoints", () => {
  it("computes mm per unit from two points and the real distance", () => {
    const result = calibrationFromPoints({ ...base, distanceMm: 3000 });
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ mmPerUnit: 10, distanceMm: 3000 }),
    });
  });

  it("uses the euclidean distance between points, not only the x axis", () => {
    const result = calibrationFromPoints({
      p1: { x: 0, y: 0 },
      p2: { x: 300, y: 400 },
      distanceMm: 5000,
    });
    // Distancia euclídea (300, 400) = 500 unidades; 5000 mm / 500 = 10 mm por unidad.
    expect(result.ok && result.value.mmPerUnit).toBe(10);
  });

  it("rejects points that are the same or almost the same", () => {
    const result = calibrationFromPoints({
      p1: { x: 10, y: 10 },
      p2: { x: 10.2, y: 10 },
      distanceMm: 1000,
    });
    expect(result.ok).toBe(false);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1_000_001])(
    "rejects an invalid real distance (%s)",
    (distanceMm) => {
      const result = calibrationFromPoints({ ...base, distanceMm });
      expect(result.ok).toBe(false);
    },
  );

  it("rejects non-finite coordinates", () => {
    const result = calibrationFromPoints({
      p1: { x: Number.NaN, y: 0 },
      p2: { x: 10, y: 0 },
      distanceMm: 1000,
    });
    expect(result.ok).toBe(false);
  });
});
