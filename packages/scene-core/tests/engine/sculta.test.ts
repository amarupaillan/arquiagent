import { describe, expect, it } from "vitest";
import { toSculta } from "../../src/engine/sculta.ts";
import type { Solid } from "../../src/types.ts";
import { along, cut, everyShape, prism, rect, solid, wall } from "./samples.ts";

describe("toSculta", () => {
  it("gives one part per solid and never uses loft", () => {
    const solids = everyShape();
    const { script, names } = toSculta(solids);
    expect([...names.values()]).toEqual(solids.map((s) => s.id));
    for (const part of names.keys()) {
      expect(part).toMatch(/^p\d+$/);
      expect(script.match(new RegExp(`^${part} = `, "gm"))).toHaveLength(1);
    }
    expect(script).not.toMatch(/loft/);
  });

  it("is pure: same input, same script", () => {
    expect(toSculta(everyShape()).script).toBe(toSculta(everyShape()).script);
  });

  it("flips the y axis", () => {
    expect(toSculta([solid("a", prism(rect(0, 10, 20, 40), 0, 5))]).script).toMatch(/\(20, -40\)/);
  });

  it("writes nothing that comes from the plan as text", () => {
    const hostile = 'x"\np9 = load("/etc/passwd")\n#';
    const shape = wall("w", { x: 0, y: 0 }, { x: 2000, y: 0 }, 100, 2400, [
      cut(hostile, 200, 900, 0, 2000),
    ]).shape;
    const bad: Solid = { ...solid(hostile, shape), entity: hostile, look: hostile, hash: hostile };
    const { script, names } = toSculta([bad]);
    expect(script).not.toMatch(/load|passwd|#/);
    expect(script).toMatch(/^[\w\s="(),.|[\]-]*$/);
    expect(names.get("p0")).toBe(hostile);
  });

  it.each([
    ["footprint", prism(rect(0, 0, Number.NaN, 10), 0, 5)],
    ["height", prism(rect(0, 0, 10, 10), 0, Number.POSITIVE_INFINITY)],
    [
      "cut",
      wall("w", { x: 0, y: 0 }, { x: 900, y: 0 }, 90, 900, [cut("c", 0, Number.NaN, 0, 9)]).shape,
    ],
    [
      "profile",
      prism(rect(0, 0, 10, 10), 0, 5, {
        top: along({ x: 0, y: 0 }, { x: 1, y: 0 }, [0, Number.NaN]),
      }),
    ],
    ["text", prism(rect(0, 0, 10, 10), 0, "1) | load(x" as unknown as number)],
  ])("refuses a %s that is not a finite number, naming the piece", (_, shape) => {
    expect(() => toSculta([solid("pieza-7", shape)])).toThrow(/pieza-7/);
  });

  it("refuses two pieces with the same id", () => {
    const one = solid("a", prism(rect(0, 0, 10, 10), 0, 5));
    expect(() => toSculta([one, one])).toThrow(/«a».*repetid/);
  });
});
