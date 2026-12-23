import type { ScaleReference } from "@arquiagent/scan-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Scale, type ScaleState, solveScale } from "../src/index.ts";
import { expectCode, MM_PER_UNIT, reference } from "./kitchen.ts";

function ok(state: ScaleState) {
  if (state.status !== "ok") throw new Error(`expected ok, got ${state.status}`);
  return state;
}
function conflict(state: ScaleState) {
  if (state.status !== "conflict") throw new Error(`expected conflict, got ${state.status}`);
  return state;
}
const errorIn5m = (...references: ScaleReference[]) =>
  ok(solveScale(references)).scale.rel_error * 5000;

describe("AC-B1 weighing", () => {
  it("gives the errors of the plan for one reference", () => {
    expect(errorIn5m(reference("a", 279))).toBeCloseTo(90, 0);
    expect(errorIn5m(reference("a", 900))).toBeCloseTo(28, 0);
    expect(errorIn5m(reference("a", 2400))).toBeCloseTo(10, 0);
    expect(errorIn5m(reference("a", 5000))).toBeCloseTo(5, 6);
  });

  it("counts the error of the real size and the one of the scan", () => {
    const tiny = 1e-6;
    expect(errorIn5m(reference("a", 1000, { real_error_mm: 3, scan_error: tiny }))).toBeCloseTo(
      15,
      3,
    );
    expect(
      errorIn5m(reference("a", 1000, { real_error_mm: tiny, scan_error: 4 / MM_PER_UNIT })),
    ).toBeCloseTo(20, 3);
    expect(
      errorIn5m(reference("a", 1000, { real_error_mm: 3, scan_error: 4 / MM_PER_UNIT })),
    ).toBeCloseTo(25, 3);
  });

  it("weighs by the inverse of the variance", () => {
    // 1 % and 0.5 %: weights 1 and 4.
    const { scale } = ok(
      solveScale([
        reference("far", 1000, { real_mm: 1010, real_error_mm: 10.1, scan_error: 1e-9 }),
        reference("near", 1000, {
          real_error_mm: 5,
          scan_error: 1e-9,
          a: { x: 0, y: 1, z: 0 },
          b: { x: 0.8, y: 1, z: 0 },
        }),
      ]),
    );
    expect(scale.mm_per_unit).toBeCloseTo(MM_PER_UNIT * 1.002, 6);
    expect(scale.rel_error).toBeCloseTo(1 / Math.sqrt(1e4 + 4e4), 9);
    expect(scale.references.map(({ id }) => id)).toEqual(["near", "far"]);
  });

  it("counts the marking of the same two points once, from either end", () => {
    const first = reference("a", 1000);
    const again = reference("b", 1000, { error_mm: 6, off: 0.002, a: first.b, b: first.a });
    const { scale } = ok(solveScale([again, first]));
    expect(scale.rel_error).toBeCloseTo(0.005, 12);
    expect(scale.mm_per_unit).toBeCloseTo(MM_PER_UNIT, 9);
    // It is still in use: another reading of the same thing that agrees.
    expect(scale.references.map(({ id }) => id)).toEqual(["a", "b"]);
    const wrong = { ...again, real_mm: 1100 };
    expect(conflict(solveScale([first, wrong])).conflicts[0]?.ids).toEqual(["a", "b"]);
  });

  it("only uses the active ones", () => {
    const off = { off: 0.5 };
    const { scale } = ok(
      solveScale([
        reference("a", 900),
        reference("b", 900, { ...off, status: "proposed" }),
        reference("c", 900, { ...off, status: "rejected" }),
      ]),
    );
    expect(scale.mm_per_unit).toBeCloseTo(MM_PER_UNIT, 9);
    expect(scale.references.map(({ id }) => id)).toEqual(["a"]);
  });

  it("measures in three dimensions", () => {
    const { scale } = ok(
      solveScale([
        reference("a", 700, { a: { x: 1, y: 1, z: 1 }, b: { x: 3, y: 4, z: 7 }, scan_error: 0.01 }),
      ]),
    );
    expect(scale.mm_per_unit).toBeCloseTo(100, 9);
  });

  it("does not depend on the order, stays inside the references and never loses certainty", () => {
    const some = fc.uniqueArray(
      fc.record({
        mm: fc.integer({ min: 300, max: 6000 }),
        off: fc.double({ min: -4e-4, max: 4e-4, noNaN: true }),
      }),
      { minLength: 1, maxLength: 8, selector: ({ mm }) => mm },
    );
    fc.assert(
      fc.property(some, (list) => {
        const all = list.map(({ mm, off }, i) => reference(`r${i}`, mm, { off }));
        const { scale } = ok(solveScale(all));
        expect(ok(solveScale([...all].reverse())).scale).toEqual(scale);
        const offs = list.map(({ off }) => off);
        const found = scale.mm_per_unit / MM_PER_UNIT - 1;
        expect(found).toBeGreaterThanOrEqual(Math.min(...offs) - 1e-12);
        expect(found).toBeLessThanOrEqual(Math.max(...offs) + 1e-12);
        const best = Math.min(...all.map((one) => ok(solveScale([one])).scale.rel_error));
        expect(scale.rel_error).toBeLessThanOrEqual(best + 1e-15);
      }),
    );
  });
});

describe("AC-B2 contradiction", () => {
  // 1 % each: they may be 3 * sqrt(2) = 4.24 % apart.
  const one = (id: string, off: number, over: Partial<ScaleReference> = {}) =>
    reference(id, 1000, { off, real_error_mm: 10 * (1 + off), scan_error: 1e-9, ...over });
  /** The same 1,000 mm between two other points. */
  const elsewhere = (y: number) => ({ a: { x: 0, y, z: 0 }, b: { x: 0.8, y, z: 0 } });

  it("averages what the errors explain, and not what they do not", () => {
    expect(solveScale([one("a", 0), one("b", 0.042)]).status).toBe("ok");
    expect(solveScale([one("a", 0), one("b", 0.043)]).status).toBe("conflict");
    expect(solveScale([one("a", 0), one("b", -0.05)]).status).toBe("conflict");
  });

  it("names both, by how much, and keeps the scale from before", () => {
    const before: Scale = ok(solveScale([one("a", 0)])).scale;
    const references = [reference("oven", 900), reference("counter", 2400, { off: 0.1 })];
    const { conflicts, scale } = conflict(solveScale(references, before));
    expect(scale).toBe(before);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ ids: ["counter", "oven"], measure_again: "oven" });
    expect(conflicts[0]?.difference).toBeCloseTo(0.1, 9);
    expect(conflicts[0]?.mm_per_unit[0]).toBeCloseTo(1375, 6);
    expect(conflicts[0]?.mm_per_unit[1]).toBeCloseTo(1250, 6);
    expect(conflicts[0]?.allowed).toBeLessThan(0.1);
    expect(conflict(solveScale(references)).scale).toBeNull();
  });

  it("asks for the one the others disagree with, even if it claims to be the best", () => {
    const { conflicts } = conflict(
      solveScale([
        one("a", 0),
        one("b", 0.004, elsewhere(1)),
        one("wrong", 0.2, { real_error_mm: 1, ...elsewhere(2) }),
      ]),
    );
    expect(conflicts).toHaveLength(2);
    expect(conflicts.map(({ measure_again }) => measure_again)).toEqual(["wrong", "wrong"]);
    expect(conflicts.map(({ sure }) => sure)).toEqual([true, true]);
  });

  it("is only sure of which one is wrong when another tells them apart", () => {
    const good = reference("wall", 5000);
    const other = reference("counter", 2400, { off: 0.02 });
    const sure = (...all: ScaleReference[]) =>
      conflict(solveScale(all)).conflicts.map((one) => [one.measure_again, one.sure]);
    expect(sure(good, other)).toEqual([["counter", false]]);
    // A sheet of paper agrees with both.
    const paper = { ...reference("paper", 279), scan_error: 0.01 };
    expect(sure(good, other, paper)).toEqual([[expect.any(String), false]]);
    expect(sure(good, other, reference("long", 4000))).toContainEqual(["counter", true]);
  });

  it("the same two points again do not tell them apart", () => {
    // If those points are badly marked, both are wrong together.
    const wrong = [one("a", 0), one("again", 0.001)];
    const { conflicts } = conflict(solveScale([...wrong, one("c", 0.2, elsewhere(1))]));
    expect(conflicts.map(({ sure }) => sure)).toEqual([false, false]);
  });

  it("puts the strongest conflict first", () => {
    const { conflicts } = conflict(solveScale([one("a", 0), one("b", 0.1), one("c", 0.4)]));
    expect(conflicts[0]?.ids).toEqual(["a", "c"]);
  });
});

describe("AC-B3 usual sizes and ceiling", () => {
  const typical = reference("door", 2000, { kind: "typical", off: 0.03, error_mm: 60 });
  const ceiling = (off: number) => reference("top", 2700, { kind: "ceiling", off });

  it("a usual size gives a provisional scale", () => {
    const { scale } = ok(solveScale([typical]));
    expect(scale.provisional).toBe(true);
    expect(scale.mm_per_unit).toBeCloseTo(MM_PER_UNIT * 1.03, 6);
  });

  it("goes away with the first real one, and does not contradict it", () => {
    const wild = { ...typical, real_mm: 4000 };
    const { scale } = ok(solveScale([wild, reference("a", 900)]));
    expect(scale.provisional).toBe(false);
    expect(scale.mm_per_unit).toBeCloseTo(MM_PER_UNIT, 9);
    expect(scale.references.map(({ id }) => id)).toEqual(["a"]);
  });

  it("the ceiling alone gives nothing", () => {
    expect(solveScale([ceiling(0)])).toEqual({ status: "none", scale: null });
    expect(solveScale([])).toEqual({ status: "none", scale: null });
  });

  it("the ceiling confirms or warns, and never moves the scale", () => {
    const alone = ok(solveScale([reference("a", 2400)]));
    expect(alone.ceiling).toEqual([]);
    const good = ok(solveScale([reference("a", 2400), ceiling(0.005)]));
    const bad = ok(solveScale([reference("a", 2400), ceiling(0.1)]));
    expect(good.scale).toEqual(alone.scale);
    expect(bad.scale).toEqual(alone.scale);
    expect(good.ceiling).toMatchObject([{ id: "top", result: "confirms" }]);
    expect(bad.ceiling).toMatchObject([{ id: "top", result: "disagrees" }]);
    expect(bad.ceiling[0]?.measured_mm).toBeCloseTo(2700, 6);
    expect(bad.ceiling[0]?.expected_mm).toBeCloseTo(2970, 6);
  });
});

describe("AC-B10 impossible references", () => {
  it.each<[string, Partial<ScaleReference>]>([
    ["NaN", { real_mm: NaN }],
    ["infinite", { real_mm: Infinity }],
    ["zero", { real_mm: 0 }],
    ["negative", { real_mm: -900 }],
    ["exact", { real_error_mm: 0 }],
    ["a NaN point", { b: { x: NaN, y: 0, z: 0 } }],
    ["a sheet without a source", { kind: "spec_sheet" }],
    ["no points", { a: undefined as never }],
  ])("%s", (_name, over) => {
    expectCode(() => solveScale([reference("a", 900, over)]), "INVALID_REFERENCE", ["a"]);
    // Also when it is not in use: a broken one is a bug in the app, not a choice of the person.
    const parked = reference("a", 900, { ...over, status: "rejected" });
    expectCode(() => solveScale([parked]), "INVALID_REFERENCE", ["a"]);
  });

  it("no distance", () => {
    const point = { x: 1, y: 1, z: 1 };
    expectCode(() => solveScale([reference("a", 900, { a: point, b: point })]), "ZERO_DISTANCE", [
      "a",
    ]);
  });

  it("two points so close that they measure nothing", () => {
    const close = reference("a", 900, { b: { x: 0.005, y: 0, z: 0 } });
    expectCode(() => solveScale([close]), "REFERENCE_TOO_UNCERTAIN", ["a"]);
    expect(solveScale([{ ...close, status: "proposed" }]).status).toBe("none");
  });

  it("repeated ids", () => {
    expectCode(() => solveScale([reference("a", 900), reference("a", 2400)]), "REPEATED_ID", ["a"]);
  });

  it("more than the result takes", () => {
    const many = Array.from({ length: 51 }, (_, i) => reference(`r${i}`, 900));
    expectCode(() => solveScale(many), "TOO_MANY_REFERENCES");
    expect(solveScale(many.slice(1)).status).toBe("ok");
  });

  it("not even a reference", () => {
    expectCode(() => solveScale([null as never]), "INVALID_REFERENCE");
  });
});
