import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { planSolids, type Solid } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { outlineOnly } from "../src/shells.ts";

function kitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
}
const solidsOf = (plan: PlanDoc): Map<string, Solid> =>
  new Map(planSolids(plan, { phase: "design" }).solids.map((s) => [s.id, s]));
/** What would be drawn in blue. */
const changed = (before: PlanDoc, after: PlanDoc): string[] => {
  const [old, next] = [solidsOf(before), solidsOf(after)];
  return [...next.values()]
    .filter((s) => old.get(s.id)?.hash !== s.hash && !outlineOnly(s, old))
    .map((s) => s.entity_type);
};

describe("what a proposal draws of floors and ceilings", () => {
  it("only the wall, when a wall divides the room", () => {
    const divided = kitchen();
    divided.walls.w9 = {
      ...divided.walls.w2!,
      id: "w9",
      a: { x: 2500, y: -75 },
      b: { x: 2500, y: 4075 },
      thickness: 100,
      kind: "new",
    };
    const drawn = changed(kitchen(), divided);
    expect(drawn).toContain("wall");
    expect(drawn).not.toContain("floor");
    expect(drawn).not.toContain("ceiling");
  });

  it("the ceiling, when it is the ceiling that changes", () => {
    const higher = kitchen();
    higher.ceilings.c1 = { id: "c1", space_id: "r1", shape: { kind: "flat", h: 3100 } };
    expect(changed(kitchen(), higher)).toContain("ceiling");
  });

  it("a new ceiling, even when the one of another room has that same height", () => {
    const shell = (id: string, x: number, z0: number): Solid =>
      ({
        id,
        entity: id,
        entity_type: "ceiling",
        shape: {
          kind: "prism",
          footprint: [
            { x, y: 0 },
            { x: x + 3000, y: 0 },
            { x: x + 3000, y: 3000 },
            { x, y: 3000 },
          ],
          z0,
          z1: z0 + 100,
        },
      }) as unknown as Solid;
    const others = new Map(
      [shell("kitchen", 0, 3000), shell("old", 3100, 2400)].map((s) => [s.id, s]),
    );
    expect(outlineOnly(shell("new", 3100, 3000), others)).toBe(false);
    expect(outlineOnly(shell("half", 0, 3000), others)).toBe(true);
  });
});
