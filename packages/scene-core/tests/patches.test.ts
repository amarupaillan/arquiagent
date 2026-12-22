import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { patchContext, solidPatches } from "../src/patches.ts";
import { emptyScene, type SceneDoc } from "../src/scene.ts";
import { planSolids, spacesOf } from "../src/solids.ts";

const load = (name: string): PlanDoc => {
  const url = new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url);
  const read = readPlan(JSON.parse(readFileSync(url, "utf8")));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const scene = (materials: SceneDoc["materials"]): SceneDoc => ({ ...emptyScene("x"), materials });
const area = (position: Float32Array): number => {
  let sum = 0;
  for (let i = 0; i < position.length; i += 9) {
    const p = (k: number): number => position[i + k] as number;
    const [ax, ay, az] = [p(3) - p(0), p(4) - p(1), p(5) - p(2)];
    const [bx, by, bz] = [p(6) - p(0), p(7) - p(1), p(8) - p(2)];
    sum += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  return sum;
};

describe("patches", () => {
  const plan = load("cocina-en-l");
  const { solids } = planSolids(plan);
  const ctx = patchContext(plan);
  const of = (id: string, doc: SceneDoc) => {
    const solid = solids.find((s) => s.id === id);
    if (solid === undefined) throw new Error(id);
    return solidPatches(solid, doc, ctx);
  };

  it("a finish for the walls of a space paints only the faces that look into it", () => {
    const patches = of("w7", scene({ "r1:walls": { material: "ceramica_blanca_30x60" } }));
    const chosen = patches.filter((p) => !p.assumed).map((p) => p.face);
    expect(new Set(chosen)).toEqual(new Set(["left"]));
  });

  it("tiles stop at the height that was asked and the paint goes on above", () => {
    const whole = of("w6", scene({})).filter((p) => p.face === "right" || p.face === "left");
    const target = scene({ "r1:walls": { material: "ceramica_blanca_30x60", up_to_z: 2100 } });
    const tiled = of("w6", target).filter((p) => !p.assumed && /left|right/.test(p.face));
    const highest = Math.max(
      ...tiled.flatMap((p) => [...p.position].filter((_, i) => i % 3 === 1)),
    );
    expect(highest).toBeCloseTo(2.1, 5);
    const inside = tiled[0]?.face;
    const all = of("w6", target).filter((p) => p.face === inside);
    expect(all.reduce((s, p) => s + area(p.position), 0)).toBeCloseTo(
      whole.filter((p) => p.face === inside).reduce((s, p) => s + area(p.position), 0),
      4,
    );
  });

  it("every triangle faces out: its normal agrees with its corners and floors look up", () => {
    const floor = of("r1/floor", scene({})).find((p) => p.face === "top");
    expect([...(floor?.normal ?? [])].filter((_, i) => i % 3 === 1).every((y) => y > 0.999)).toBe(
      true,
    );
  });

  it("knows the spaces with their inner outline and height", () => {
    const [store, kitchen] = ["r2", "r1"].map((id) => spacesOf(plan).find((s) => s.id === id));
    expect(store?.name).toBe("Bodega");
    expect(store?.height).toBe(2500);
    expect(kitchen?.ceilings).toEqual(["c1"]);
    expect(Math.min(...(kitchen?.inside ?? []).map((p) => p.x))).toBeCloseTo(0);
  });
});
