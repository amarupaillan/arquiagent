import type { Equipment } from "@arquiagent/ops-schema";
import { emptyPlan } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { type ModelBounds, modelSize, placeModels } from "../src/library.ts";
import { planSolids } from "../src/solids.ts";

const oven: Equipment = {
  id: "e1",
  catalog_id: "p1",
  label: "Horno combi",
  footprint: { w: 800, d: 600 },
  position: { x: 3000, y: 2000 },
  rotation: 0,
  provisional: false,
  height: 900,
  mount: "floor",
};
const planOf = (over: Partial<Equipment> = {}) => ({
  ...emptyPlan(),
  equipment: { e1: { ...oven, ...over } },
});
const place = (over: Partial<Equipment>, bounds: ModelBounds) => {
  const plan = planOf(over);
  const { solids } = planSolids(plan, { phase: "design" });
  return placeModels(plan, solids, new Map([["p1", { url: "/a.glb", bounds }]]));
};
/** Puts a point of the file through the matrix. */
const at = (m: readonly number[], [x, y, z]: readonly [number, number, number]) =>
  [0, 1, 2].map(
    (r) =>
      Math.round(
        1e6 * ((m[r] ?? 0) * x + (m[4 + r] ?? 0) * y + (m[8 + r] ?? 0) * z + (m[12 + r] ?? 0)),
      ) /
        1e6 +
      0,
  );
const determinant = (m: readonly number[]) => {
  const g = (i: number) => m[i] ?? 0;
  return g(5) * (g(0) * g(10) - g(8) * g(2));
};
const METRES: ModelBounds = { min: [-0.4, 0, -0.3], max: [0.4, 0.9, 0.3] };

describe("3D files in their place", () => {
  it("a file of the right size only moves", () => {
    const [placed] = place({}, METRES);
    expect(placed).toMatchObject({ entity: "e1", url: "/a.glb" });
    expect(at(placed!.matrix, [0, 0, 0])).toEqual([3, 0, 2]);
    expect(at(placed!.matrix, METRES.max)).toEqual([3.4, 0.9, 2.3]);
  });

  it("millimetres and any origin end up the size of the plan", () => {
    const [placed] = place({}, { min: [100, 50, 0], max: [900, 950, 600] });
    expect(at(placed!.matrix, [100, 50, 0])).toEqual([2.6, 0, 1.7]);
    expect(at(placed!.matrix, [900, 950, 600])).toEqual([3.4, 0.9, 2.3]);
  });

  it("turns the same way as the plan: with 90° the front looks to -x", () => {
    const [placed] = place({ rotation: 90 }, METRES);
    const [x, , z] = at(placed!.matrix, [0, 0, 0.3]);
    expect([x, z]).toEqual([2.7, 2]);
  });

  it("a file drawn sideways is turned, never mirrored", () => {
    const [placed] = place({}, { min: [-0.3, 0, -0.4], max: [0.3, 0.9, 0.4] });
    const corners = [at(placed!.matrix, [-0.3, 0, -0.4]), at(placed!.matrix, [0.3, 0.9, 0.4])];
    expect(corners.map(([x]) => x).sort()).toEqual([2.6, 3.4]);
    expect(corners.map(([, , z]) => z).sort()).toEqual([1.7, 2.3]);
    expect(determinant(placed!.matrix)).toBeGreaterThan(0);
    expect(determinant(place({}, METRES)[0]!.matrix)).toBeGreaterThan(0);
  });

  it("stands where the drawn piece stands", () => {
    const [placed] = place({ base_z: 1200, mount: "wall" }, METRES);
    expect(at(placed!.matrix, [0, 0, 0])[1]).toBeCloseTo(1.2, 6);
  });

  it("without file, catalogue or volume there is nothing to place", () => {
    const flat: ModelBounds = { min: [0, 0, 0], max: [1, 0, 1] };
    expect(place({}, flat)).toEqual([]);
    expect(place({ catalog_id: "other" }, METRES)).toEqual([]);
    expect(placeModels(planOf(), [], new Map([["p1", { url: "/a.glb", bounds: METRES }]]))).toEqual(
      [],
    );
  });

  it("says its size in millimetres", () => {
    expect(modelSize(METRES)).toEqual({ w: 800, d: 600, h: 900 });
  });
});
