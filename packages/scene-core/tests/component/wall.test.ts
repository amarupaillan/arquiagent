import type { Component, PartShape } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { boundsOf } from "../../src/component/shape.ts";
import { drawnNotes, pieceParts } from "../../src/parts.ts";
import { patchContext, solidPatches } from "../../src/patches.ts";
import { emptyScene, type SceneDoc } from "../../src/scene.ts";
import { planSolids } from "../../src/solids.ts";
import { P, room, wallOf } from "../room.ts";
import { changed, expectSound, partsOf } from "./helpers.ts";

const pipe = (gap = 1000): PartShape => ({
  kind: "tube",
  axis: "y",
  x: { at: "start", gap, size: 50 },
  y: { at: "center" },
  z: { at: "start", gap: 400, size: 50 },
});
const withWall = (parts: Component["parts"], b = P(6000, 0)): PlanDoc => {
  const base = room();
  return {
    ...base,
    walls: { ...base.walls, w1: wallOf("w1", P(0, 0), b, { component: { parts } }) },
  };
};
const left = (plan: PlanDoc, materials: SceneDoc["materials"] = {}): string[] => {
  const solid = planSolids(plan).solids.find((s) => s.id === "w1")!;
  const patches = solidPatches(solid, { ...emptyScene("x"), materials }, patchContext(plan));
  return [...new Set(patches.filter((p) => p.face === "left").map((p) => p.material.key))];
};
const known = "acero_inoxidable";

describe("a wall by its parts", () => {
  it("shows what covers it, and under that, what it is built of", () => {
    expect(left(withWall({ core: { material: known } }))).toEqual([known]);
    const both = { core: { material: "granito_gris" }, cladding: { material: known } };
    expect(left(withWall(both))).toEqual([known]);
    expect(left(withWall({ ...both, cladding: { material: known, hidden: true } }))).toEqual([
      "granito_gris",
    ]);
  });

  it("goes before the finish of the room and after one put on that wall", () => {
    const plan = withWall({ cladding: { material: known } });
    expect(left(plan, { "r1:walls": { material: "granito_negro" } })).toEqual([known]);
    expect(left(plan, { w1: { material: "granito_negro" } })).toEqual(["granito_negro"]);
  });

  it("a drain goes through it and is seen on both sides, also in a diagonal wall", () => {
    for (const end of [P(6000, 0), P(4000, 3000)]) {
      const { solids, warnings } = planSolids(withWall({ drain_1: { shape: pipe() } }, end));
      const drain = solids.find((s) => s.id === "w1/drain_1")!;
      expectSound([drain]);
      const { x, y, z } = boundsOf([drain.shape]);
      expect((z[0] + z[1]) / 2).toBeCloseTo(425, 0);
      const length = Math.hypot(end.x, end.y);
      const at = { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2 };
      expect((at.x * end.x + at.y * end.y) / length).toBeCloseTo(1025, 0);
      expect((at.y * end.x - at.x * end.y) / length).toBeCloseTo(0, 0);
      expect(drain.entity).toBe("w1");
      expect(warnings.filter((w) => w.entity_ids.includes("w1"))).toEqual([]);
    }
  });

  it("tells the one that a shorter wall left out", () => {
    const { solids, warnings } = planSolids(withWall({ drain_1: { shape: pipe(7000) } }));
    expect(solids.some((s) => s.id === "w1/drain_1")).toBe(false);
    expect(warnings.map((w) => w.message).join()).toMatch(/desagüe.*fuera del muro/);
  });

  it("without changes it is the same wall", () => {
    expect(planSolids(withWall({})).solids).toEqual(planSolids(room()).solids);
  });
});

describe("what was made up", () => {
  it("is drawn as assumed until somebody measures it", () => {
    const drain = (approx?: string) =>
      planSolids(
        withWall({ drain_1: { shape: pipe(), ...(approx ? { approx } : {}) } }),
      ).solids.find((s) => s.id === "w1/drain_1");
    expect(drain("supuesto")?.assumed).toBe(true);
    expect(drain()?.assumed).toBe(false);
  });
});

describe("joints", () => {
  it("are listed and not drawn until somebody asks for them", () => {
    const usual = changed("Estantería", {});
    expect(partsOf(usual, "joint_1")).toEqual([]);
    const plan = { ...room(), equipment: { e1: { ...usual, id: "e1" } } } as PlanDoc;
    const all = pieceParts(plan, "e1").filter((p) => p.group === "joint");
    expect(all.length).toBeGreaterThan(1);
    expect(all.every((p) => p.hidden)).toBe(true);
  });

  it("one per level, sound, of their own material, and they go away with their level", () => {
    const parts = { joint: { hidden: false, material: known } };
    const eq = changed("Estantería", parts);
    const joint = partsOf(eq, "joint_1");
    expect(joint).toHaveLength(1);
    expect(joint[0]?.material).toBe(known);
    expectSound(joint);
    const less = changed("Estantería", { ...parts, shelf_1: { hidden: true } });
    expect(partsOf(less, "joint_2")).toHaveLength(1);
    const none = changed("Estantería", { ...parts, shelf: { hidden: true } });
    expect(partsOf(none, "joint_1")).toEqual([]);
  });
});

describe("a cut in a worktop", () => {
  const cut = (over: Partial<PartShape> = {}): PartShape => ({
    kind: "box",
    cut: true,
    x: { at: "start", gap: 100, size: 200 },
    y: { at: "end", gap: 100, size: 150 },
    z: { at: "end", size: 20 },
    ...over,
  });
  const volume = (shape: Parameters<typeof boundsOf>[0][number]): number => {
    const all = shape.kind === "group" ? shape.shapes : [shape];
    return all.reduce((sum, one) => {
      const { x, y, z } = boundsOf([one]);
      return sum + (x[1] - x[0]) * (y[1] - y[0]) * (z[1] - z[0]);
    }, 0);
  };

  it("takes away what it says and leaves the bottom", () => {
    const size = { footprint: { w: 1200, d: 700 }, height: 900 };
    const [before] = partsOf(changed("Mesón", {}, size), "top");
    const eq = changed("Mesón", { notch_1: { shape: cut() } }, size);
    const [after] = partsOf(eq, "top");
    expectSound([after!]);
    expect(volume(before!.shape) - volume(after!.shape)).toBeCloseTo(200 * 150 * 20, -1);
    expect(partsOf(eq, "notch_1")).toEqual([]);
  });

  it("says so when it touches nothing", () => {
    const eq = changed("Mesón", { notch_1: { shape: cut({ z: { at: "after", size: 20 } }) } });
    const plan = { ...room(), equipment: { e1: { ...eq, id: "e1" } } } as PlanDoc;
    expect(drawnNotes(plan, "e1").join()).toMatch(/no toca ninguna lámina/);
  });
});
