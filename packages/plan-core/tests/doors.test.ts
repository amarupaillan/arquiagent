import type { Opening } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { apply, emptyDoc, invert, planDrawing, render, sweeps } from "../src/index.ts";

const LEAVES = ["swing", "sliding", "strip", "cold_room"] as const;

function plan(over: Partial<Opening> = {}) {
  const built = apply(emptyDoc(), [
    {
      op: "wall.add",
      id: "n",
      a: { x: 0, y: 0 },
      b: { x: 4000, y: 0 },
      thickness: 100,
      kind: "existing",
    },
    { op: "opening.add", id: "p1", wall_id: "n", offset: 1500, width: 900, type: "door", ...over },
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
const symbol = (over: Partial<Opening> = {}) => planDrawing(plan(over)).openings[0]!;

describe("door leaves in the plan", () => {
  it("a hinged door is drawn the same with and without saying so, and old plans stay as they were", () => {
    const { lines, arcs } = symbol();
    expect(symbol({ leaf: "hinged" })).toMatchObject({ lines, arcs });
    expect(plan().openings.p1).not.toHaveProperty("leaf");
  });

  it.each(LEAVES)("%s has a symbol of its own, also in the SVG", (leaf) => {
    const drawn = symbol({ leaf });
    expect(drawn.lines).not.toEqual(symbol().lines);
    expect(drawn.arcs.length > 0).toBe(sweeps({ leaf }));
    const flat = [...drawn.lines.flat(), ...drawn.arcs.flatMap((a) => [a.from, a.to, a.center])];
    expect(flat.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(render(plan({ leaf }))).not.toBe(render(plan()));
  });

  it("a swing door sweeps both sides; a sliding one stays next to its wall, on its side", () => {
    const ys = symbol({ leaf: "swing" }).arcs.map((arc) => Math.sign(arc.from.y));
    expect(ys.sort()).toEqual([-1, 1]);
    const leafOf = (swing: "left" | "right") =>
      symbol({ leaf: "sliding", swing })
        .lines.slice(2)
        .flat()
        .map((p) => p.y);
    expect(Math.min(...leafOf("left"))).toBeGreaterThan(50);
    expect(Math.max(...leafOf("right"))).toBeLessThan(-50);
    expect(Math.max(...leafOf("left"))).toBeLessThan(200);
  });

  it("can be changed and changed back", () => {
    const doc = plan();
    const ops = [{ op: "opening.set" as const, id: "p1", patch: { leaf: "sliding" as const } }];
    const undo = invert(doc, ops);
    const changed = apply(doc, ops);
    if (!changed.ok || !undo.ok) throw new Error("no se pudo cambiar");
    expect(changed.value.openings.p1?.leaf).toBe("sliding");
    const back = apply(changed.value, undo.value);
    if (!back.ok) throw new Error(back.error.message);
    expect(back.value).toEqual(doc);
  });
});
