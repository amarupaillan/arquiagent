import type { Finish } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { partNames, resolveFinish } from "../src/finishes.ts";
import { type Patch, patchContext, solidPatches } from "../src/patches.ts";
import { sceneOf, zoneAt } from "../src/plan-scene.ts";
import { orphansOf } from "../src/scene-ops.ts";
import { planSolids, spacesOf } from "../src/solids.ts";
import { solid } from "./finishes/helpers.ts";
import { P, room, wallOf } from "./room.ts";

const grey: Finish = { material: "porcelanato" };
const wood: Finish = { material: "roble" };
const steel: Finish = { material: "acero-inox-304" };

const floorOf = (plan: PlanDoc): Patch[] => {
  const ctx = patchContext(plan);
  return planSolids(plan)
    .solids.filter((s) => s.entity_type === "floor")
    .flatMap((s) => solidPatches(s, sceneOf(plan), ctx))
    .filter((p) => p.face === "top");
};
/** Square metres. */
const area = (patches: readonly Patch[]): number =>
  patches.reduce((sum, { position: p }) => {
    let own = 0;
    for (let i = 0; i < p.length; i += 9) {
      const at = (k: number): number => p[i + k] as number;
      own += Math.abs((at(3) - at(0)) * (at(8) - at(2)) - (at(5) - at(2)) * (at(6) - at(0))) / 2;
    }
    return sum + own;
  }, 0);
const square = (x: number, y: number, side: number) => [
  P(x, y),
  P(x + side, y),
  P(x + side, y + side),
  P(x, y + side),
];

describe("which finish wins", () => {
  const scene = (materials: Record<string, Finish>) => ({ materials });
  const shelf = solid({ id: "e1/shelf_2", entity_type: "equipment", look: "steel" });

  it("a part answers to its own name and to the name of its group", () => {
    expect(partNames("e2/bowl_1_left")).toEqual(["e2/bowl_1_left", "e2/bowl_1", "e2/bowl"]);
    expect(partNames("w3")).toEqual(["w3"]);
    expect(partNames("room_1/floor")).toEqual(["room_1/floor"]);
  });

  it("the part goes over its group, and the group over the whole piece", () => {
    const all = { "e1/shelf_2": wood, "e1/shelf": grey, e1: steel };
    expect(resolveFinish(scene(all), shelf, "top").finish).toBe(wood);
    expect(resolveFinish(scene({ "e1/shelf": grey, e1: steel }), shelf, "top").finish).toBe(grey);
    expect(resolveFinish(scene({ e1: steel }), shelf, "top").finish).toBe(steel);
  });

  it("a whole piece does not cover its glass, its rubber nor its taps", () => {
    const glass = solid({ id: "e1/window_1", entity_type: "equipment", look: "glass" });
    const tap = solid({ id: "e1/faucet_1", entity_type: "equipment", look: "steel" });
    expect(resolveFinish(scene({ e1: wood }), glass, "side").assumed).toBe(true);
    expect(resolveFinish(scene({ e1: wood }), tap, "side").assumed).toBe(true);
    // Asked for by its name, it does.
    expect(resolveFinish(scene({ "e1/faucet": wood }), tap, "side").finish).toBe(wood);
  });

  it("every space takes what is chosen for all of them, unless it has its own", () => {
    const floor = solid({ id: "r1/floor", entity_type: "floor", look: "floor" });
    const ctx = { spacesOf: () => ["r1"] };
    expect(resolveFinish(scene({ "*:floor": grey }), floor, "top", ctx).finish).toBe(grey);
    const both = scene({ "*:floor": grey, "r1:floor": wood });
    expect(resolveFinish(both, floor, "top", ctx).finish).toBe(wood);
    expect(resolveFinish(scene({ "*:floor": grey }), floor, "bottom", ctx).assumed).toBe(true);
  });
});

describe("the finishes of the plan", () => {
  const unnamed = (parts: Partial<PlanDoc> = {}): PlanDoc => room({ spaces: {}, ...parts });
  const id = spacesOf(unnamed())[0]?.id ?? "";

  it("the floor of a space without a name takes its finish", () => {
    expect(id).toMatch(/^room:/);
    const [floor] = floorOf(unnamed({ finishes: { [`${id}:floor`]: grey } }));
    expect(floor?.assumed).toBe(false);
  });

  it("the floor keeps its finish when the space gets a name", () => {
    const named = room({ finishes: { [`${id}:floor`]: grey } });
    expect(sceneOf(named).materials).toEqual({ "r1:floor": grey });
  });

  it("and when somebody adds a wall that splits the space", () => {
    const w5 = wallOf("w5", P(4000, 0), P(4000, 4000));
    const split = unnamed({
      walls: { ...unnamed().walls, w5 },
      finishes: { [`${id}:floor`]: grey },
    });
    expect(floorOf(split).some((p) => !p.assumed)).toBe(true);
  });

  it("what was chosen for the space with its new name is not lost", () => {
    const named = room({ finishes: { [`${id}:floor`]: grey, "r1:floor": wood } });
    expect(sceneOf(named).materials).toEqual({ "r1:floor": wood });
  });

  it("nothing is an orphan for being of every space or of a group of parts", () => {
    const plan = room({ finishes: { "*:floor": grey, "r1:walls": wood, "zz/top": steel } });
    const { solids } = planSolids(plan);
    expect(orphansOf(sceneOf(plan), solids, ["r1"])).toEqual(["zz/top"]);
  });
});

describe("areas of floor", () => {
  const z1 = { id: "z1", polygon: square(1000, 1000, 1000), finish: wood };

  it("cuts its area out of the floor and leaves the rest as it was", () => {
    const whole = area(floorOf(room()));
    const floor = floorOf(room({ finishes: { "r1:floor": grey }, zones: { z1 } }));
    const own = floor.filter((p) => p.material.key === "roble");
    expect(area(own)).toBeCloseTo(1, 6);
    expect(area(floor)).toBeCloseTo(whole, 6);
  });

  it("the way the outline was drawn does not matter", () => {
    const turned = { ...z1, polygon: [...z1.polygon].reverse() };
    const own = floorOf(room({ zones: { z1: turned } })).filter((p) => !p.assumed);
    expect(area(own)).toBeCloseTo(1, 6);
  });

  it("where two meet, the last one is on top", () => {
    const z10 = { id: "z10", polygon: square(1500, 1000, 1000), finish: steel };
    const plan = room({ zones: { z10, z1 } });
    const floor = floorOf(plan);
    expect(area(floor.filter((p) => p.material.key === "roble"))).toBeCloseTo(0.5, 6);
    expect(area(floor.filter((p) => p.material.key === "acero-inox-304"))).toBeCloseTo(1, 6);
    expect(zoneAt(plan, P(1700, 1500))?.id).toBe("z10");
    expect(zoneAt(plan, P(1200, 1500))?.id).toBe("z1");
    expect(zoneAt(plan, P(5000, 3500))).toBeUndefined();
  });

  it("one that goes past the walls stays inside the room", () => {
    const out = { ...z1, polygon: square(-1000, -1000, 2000) };
    const whole = area(floorOf(room()));
    const floor = floorOf(room({ zones: { z1: out } }));
    expect(area(floor)).toBeCloseTo(whole, 6);
    expect(area(floor.filter((p) => !p.assumed))).toBeLessThanOrEqual(1);
  });
});

describe("the walls of every space", () => {
  it("are the faces that a space sees, and not the outside of the building", () => {
    const doc = room({ finishes: { "*:walls": { material: "ceramica" } } });
    const context = patchContext(doc);
    const faces = planSolids(doc)
      .solids.filter((solid) => solid.entity_type === "wall")
      .flatMap((solid) => solidPatches(solid, sceneOf(doc), context))
      .filter(({ face }) => face === "left" || face === "right");
    const tiled = faces.filter(({ material }) => material.key.startsWith("ceramica"));
    expect(tiled.length).toBeGreaterThan(0);
    for (const { solid, face } of faces) {
      const inside = (context.walls.get(`${solid.id}:${face}`) ?? []).length > 0;
      expect(tiled.some((patch) => patch.solid === solid && patch.face === face)).toBe(inside);
    }
  });
});
