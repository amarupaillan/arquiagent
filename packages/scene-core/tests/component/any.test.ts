import { type PartSpec, Surface } from "@arquiagent/ops-schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { drawEquipment, equipmentSolids } from "../../src/equipment.ts";
import { LABELS } from "../equipment/helpers.ts";
import { changed, expectSound } from "./helpers.ts";

const mm = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const some = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined, freq: 2 });
const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

const surface = fc
  .record({
    kind: fc.constantFrom(...Surface.shape.kind.options),
    pitch: some(mm(5, 1000)),
    bar: some(mm(1, 200)),
    run: some(fc.constantFrom("width" as const, "depth" as const, "height" as const)),
  })
  .map(defined);
const spec = fc
  .record({
    surface: some(surface),
    hidden: some(fc.boolean()),
    z: some(mm(-500, 3000)),
    size: some(fc.record({ w: some(mm(1, 3000)), h: some(mm(1, 3000)) }).map(defined)),
    shift: some(fc.record({ x: some(mm(-900, 900)), z: some(mm(-900, 900)) }).map(defined)),
    material: some(fc.constant("cobre")),
  })
  .map(defined);
const span = fc
  .record({
    at: fc.constantFrom("start", "center", "end", "before", "after"),
    gap: some(mm(-300, 900)),
    size: some(mm(1, 2000)),
  })
  .map(defined);
const shape = fc
  .record({
    kind: fc.constantFrom("box", "tube"),
    x: span,
    y: span,
    z: span,
    axis: some(fc.constantFrom("x", "y", "z")),
    repeat: some(
      fc.record({ along: fc.constantFrom("x", "y", "z"), count: fc.integer({ min: 2, max: 60 }) }),
    ),
  })
  .map(defined);

describe("whatever is asked of a piece", () => {
  it("forty posts on a short unit still leave a shelf between them", () => {
    const eq = changed("estantería", { post: { count: 40 } }, { footprint: { w: 300, d: 300 } });
    expectSound(equipmentSolids(eq).solids);
  });

  it("seven tubes squeezed into one millimetre are still closed", () => {
    const shape = {
      kind: "tube",
      x: { at: "start" },
      y: { at: "start" },
      z: { at: "start", size: 1 },
      axis: "y",
      repeat: { along: "x", count: 7 },
    } as const;
    const footprint = { w: 2776.957711812651, d: 300 };
    const eq = changed("cocina 6 quemadores", { extra: { size: { w: 1 }, shape } }, { footprint });
    expectSound(equipmentSolids(eq).solids);
  });

  it("two worktops over a shelf: each one with its own joints", () => {
    const parts = { top: { count: 2 }, joint: { hidden: false } };
    const eq = changed("mesón de trabajo", parts, { footprint: { w: 1200, d: 600 } });
    const joints = equipmentSolids(eq).solids.filter((s) => s.part?.startsWith("joint_"));
    expect(joints.map((s) => s.id).sort()).toEqual(["e1/joint_1", "e1/joint_2", "e1/joint_3"]);
  });

  it("copies squeezed to nothing are drawn as one solid, and it is said", () => {
    const shape = {
      kind: "box",
      x: { at: "start" },
      y: { at: "start" },
      z: { at: "start", size: 1 },
      repeat: { along: "z", count: 2 },
    } as const;
    const eq = changed("refrigerador 2 puertas", { extra: { size: { h: 1 }, shape } });
    expectSound(equipmentSolids(eq).solids);
    expect(drawEquipment(eq).made.notes.join()).toMatch(/no caben tantas/);
  });

  it("gives closed solids with their own names, and the same ones every time", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...Object.values(LABELS)),
        fc.tuple(spec, spec, spec, shape),
        fc.tuple(fc.nat(), fc.nat(), fc.nat(), fc.integer({ min: 0, max: 40 })),
        fc.record({ w: mm(300, 3000), d: mm(300, 1200) }),
        (label, [a, b, c, own], [i, j, k, count], footprint) => {
          const usual = drawEquipment(changed(label, {}, { footprint })).made.parts;
          const id = (n: number): string => usual[n % usual.length]!.id;
          const group = id(k).replace(/_\d+$/, "");
          const parts = {
            [id(i)]: a,
            [id(j)]: b,
            [group]: { ...c, count },
            extra: { ...a, shape: own } as PartSpec,
          };
          const eq = changed(label, parts, { footprint });
          const { solids } = equipmentSolids(eq);
          expect(new Set(solids.map((s) => s.id)).size).toBe(solids.length);
          expectSound(solids);
          expect(equipmentSolids(eq).solids).toEqual(solids);
        },
      ),
      { numRuns: 120 },
    );
  }, 60_000);
});
