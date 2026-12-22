import { describe, expect, it } from "vitest";

import { cardSpot } from "../components/plan/card-spot";

const frame = { width: 1000, height: 700 };
const finger = { x: 400, y: 300 };

describe("dónde va la tarjeta en la maqueta", () => {
  it("va junto a la pieza completa", () => {
    const seen = { left: 100, top: 200, width: 300, height: 150 };
    expect(cardSpot(seen, finger, frame)).toEqual({ x0: 100, y0: 200, x1: 400, y1: 350 });
  });

  it("va junto al dedo si la pieza ocupa media maqueta", () => {
    const wall = { left: 0, top: 200, width: 900, height: 150 };
    const near = { left: 100, top: 0, width: 200, height: 600 };
    const besideFinger = { x0: 372, y0: 272, x1: 428, y1: 328 };
    expect(cardSpot(wall, finger, frame)).toEqual(besideFinger);
    expect(cardSpot(near, finger, frame)).toEqual(besideFinger);
  });

  it("va junto al dedo si no se sabe dónde está, y al centro si nadie tocó", () => {
    expect(cardSpot(null, finger, frame).x0).toBe(372);
    expect(cardSpot(null, null, frame)).toEqual({ x0: 472, y0: 322, x1: 528, y1: 378 });
  });
});
