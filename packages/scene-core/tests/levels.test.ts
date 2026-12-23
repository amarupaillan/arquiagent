import type { FloorShape } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { meshSolid, meshVolume, openEdges } from "../src/mesh.ts";
import { heightAt } from "../src/profile.ts";
import { pickedAt, targetAt } from "../src/talk/index.ts";
import { patchContext, solidPatches } from "../src/patches.ts";
import { sceneOf } from "../src/plan-scene.ts";
import { emptyScene } from "../src/scene.ts";
import { planSolids } from "../src/solids.ts";
import type { PrismShape, Solid } from "../src/types.ts";
import { P, room } from "./room.ts";

/** El lado derecho del recinto, por la cara interior de sus muros. */
const RIGHT = [P(3000, 50), P(5950, 50), P(5950, 3950), P(3000, 3950)];
const withLevel = (shape: FloorShape, extra: Partial<PlanDoc> = {}, polygon = RIGHT): PlanDoc =>
  room({ floor_levels: { f1: { id: "f1", polygon, shape } }, ...extra });
const RAISED: FloorShape = { kind: "flat", z: 150 };

const all = (plan: PlanDoc, entity: string): Solid[] =>
  planSolids(plan).solids.filter((s) => s.entity === entity);
const prism = (solid: Solid | undefined): PrismShape => {
  if (solid?.shape.kind !== "prism") throw new Error("no prism");
  return solid.shape;
};
const top = (solids: readonly Solid[], x: number, y: number): number | undefined => {
  const floors = solids.filter((s) => s.entity_type === "floor").map(prism);
  const over = floors.find((s) => {
    const xs = s.footprint.map((p) => p.x);
    const ys = s.footprint.map((p) => p.y);
    return x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys);
  });
  return over && (over.top ? heightAt(over.top, P(x, y)) : over.z1);
};
const door = {
  openings: { o1: { id: "o1", wall_id: "w2", offset: 1500, width: 900, type: "door" } },
} as unknown as Partial<PlanDoc>;
const oven = (x: number) =>
  ({
    equipment: {
      e1: {
        id: "e1",
        label: "Mesa",
        position: P(x, 2000),
        rotation: 0,
        footprint: { w: 800, d: 800 },
        height: 900,
        provisional: true,
      },
    },
  }) as unknown as Partial<PlanDoc>;
const footOf = (plan: PlanDoc, id: string): number =>
  Math.min(
    ...all(plan, id).flatMap((s) =>
      Array.from(meshSolid(s).positions).filter((_, i) => i % 3 === 2),
    ),
  );

describe("floors at different heights", () => {
  it("leaves a plan without levels exactly as it was", () => {
    const plain = planSolids(room(oven(2000)));
    const same = withLevel(RAISED, oven(2000));
    delete same.floor_levels;
    expect(planSolids(same)).toEqual(plain);
  });

  it("raises its part, and the rest of the floor stays", () => {
    const { solids } = planSolids(withLevel(RAISED));
    expect(top(solids, 1000, 2000)).toBe(0);
    expect(top(solids, 4500, 2000)).toBe(150);
  });

  it("covers the room once: no hole and nothing on top of another", () => {
    for (const shape of [
      RAISED,
      { kind: "steps", from_z: 0, to_z: 300, dir_deg: 0, count: 2 },
      { kind: "ramp", from_z: 0, to_z: 200, dir_deg: 0 },
    ] as FloorShape[]) {
      const floors = planSolids(withLevel(shape)).solids.filter((s) => s.entity_type === "floor");
      const area = floors.reduce((sum, solid) => {
        const { footprint } = prism(solid);
        const twice = footprint.reduce((n, p, i) => {
          const q = footprint[(i + 1) % footprint.length] ?? p;
          return n + p.x * q.y - q.x * p.y;
        }, 0);
        return sum + Math.abs(twice) / 2;
      }, 0);
      expect(area).toBeCloseTo(6000 * 4000, -2);
      for (const solid of floors) {
        const mesh = meshSolid(solid);
        expect(openEdges(mesh)).toBe(0);
        expect(meshVolume(mesh)).toBeGreaterThan(0);
      }
    }
  });

  it("goes up step by step, and along a ramp", () => {
    const steps = planSolids(
      withLevel({ kind: "steps", from_z: 0, to_z: 300, dir_deg: 0, count: 2 }),
    );
    expect(top(steps.solids, 3500, 2000)).toBe(150);
    expect(top(steps.solids, 5000, 2000)).toBe(300);
    const ramp = planSolids(withLevel({ kind: "ramp", from_z: 0, to_z: 295, dir_deg: 0 }));
    expect(top(ramp.solids, 4475, 2000)).toBeCloseTo(147.5, 0);
  });

  it("falls towards its channel from both sides", () => {
    const plan = withLevel(
      { kind: "fall", z: 0, percent: 2, service_id: "p1" },
      {
        services: {
          p1: {
            id: "p1",
            service: "drain",
            host: { on: "floor", at: P(4500, 500) },
            run: { to: P(4500, 3500), width: 200 },
            equipment_ids: [],
          },
        },
      },
    );
    const { solids } = planSolids(plan);
    const [a, b, c] = [3100, 4400, 5900].map((x) => top(solids, x, 2000) ?? NaN) as [
      number,
      number,
      number,
    ];
    expect(a - b).toBeCloseTo(26, 0);
    expect(c).toBeGreaterThan(b);
  });

  it("takes the walls down to a lower floor, and never leaves them in the air", () => {
    const low = withLevel({ kind: "flat", z: -200 });
    expect(footOf(low, "w2")).toBe(-200);
    expect(footOf(low, "w4")).toBe(0);
    expect(footOf(withLevel(RAISED), "w2")).toBe(0);
  });

  it("puts a door on the floor it opens to", () => {
    expect(footOf(withLevel(RAISED, door), "o1")).toBe(130);
    expect(footOf(room(door), "o1")).toBe(-20);
    const cut = prism(all(withLevel(RAISED, door), "w2")[0]).cuts?.[0];
    expect(cut).toMatchObject({ z0: 150, z1: 2150 });
  });

  it("leaves no strip of the other floor in the doorway", () => {
    const { solids } = planSolids(withLevel({ kind: "flat", z: -200 }, door));
    expect(top(solids, 5990, 2000)).toBe(-200);
  });

  it("stands an equipment on its floor, and one between two on the higher", () => {
    expect(footOf(withLevel(RAISED, oven(1500)), "e1")).toBe(0);
    expect(footOf(withLevel(RAISED, oven(4500)), "e1")).toBe(150);
    expect(footOf(withLevel(RAISED, oven(2900)), "e1")).toBe(150);
  });

  it("goes over the floor of its room", () => {
    const spaces = {
      r1: { id: "r1", name: "Cocina", use: "kitchen", anchor: P(5000, 3000), floor_z: 100 },
    } as PlanDoc["spaces"];
    const { solids } = planSolids(withLevel(RAISED, { spaces }));
    expect(top(solids, 1000, 2000)).toBe(100);
    expect(top(solids, 4500, 2000)).toBe(250);
  });

  it("takes the finish of the floor of its room, and changing it changes that one", () => {
    const plan = withLevel(RAISED);
    const solid = all(plan, "f1")[0] as Solid;
    const scene = { version: 1, materials: { "r1:floor": { material: "gres_rojo_20x20" } } };
    const patches = solidPatches(solid, scene as never, patchContext(plan));
    expect(patches.find((p) => p.face === "top")?.material.key).toBe("gres");
    const hit = { entity_id: "f1", point: { x: 4500, y: 2000, z: 150 }, face: "top" } as const;
    const picked = pickedAt(plan, hit as never);
    expect(picked && targetAt(picked)).toBe("r1:floor");
  });
});

describe("the finish of a raised floor", () => {
  const red = { material: "porcelanato", color: "#aa3333" };
  const zones = {
    z1: { id: "z1", polygon: [P(3000, 0), P(6000, 0), P(6000, 4000), P(3000, 4000)], finish: red },
  };
  const painted = (plan: PlanDoc) => {
    const context = patchContext(plan);
    return planSolids(plan)
      .solids.filter((solid) => solid.entity_type === "floor")
      .flatMap((solid) => solidPatches(solid, emptyScene("plan"), context));
  };

  it.each<[string, FloorShape]>([
    ["platform", RAISED],
    ["ramp", { kind: "ramp", from_z: 0, to_z: 150, dir_deg: 0 }],
    ["steps", { kind: "steps", from_z: 0, to_z: 300, dir_deg: 0, count: 2 }],
  ])("a %s takes the one of its zone, also on its front", (_name, shape) => {
    const own = painted(withLevel(shape, { zones })).filter(
      (p) => p.solid.entity === "f1" && p.face !== "bottom",
    );
    expect(own.length).toBeGreaterThan(1);
    expect(new Set(own.map((p) => p.target))).toEqual(new Set(["z1"]));
  });

  it("a zone over half of it paints only that half of its top", () => {
    const half = {
      z1: { ...zones.z1, polygon: [P(4500, 0), P(6000, 0), P(6000, 4000), P(4500, 4000)] },
    };
    const tops = painted(withLevel(RAISED, { zones: half })).filter(
      (p) => p.solid.entity === "f1" && p.face === "top",
    );
    expect(tops.map((p) => p.target).sort()).toEqual(["z1", undefined]);
  });

  it("a zone over half of a ramp paints only that half of its side", () => {
    const half = {
      z1: { ...zones.z1, polygon: [P(4500, 0), P(6000, 0), P(6000, 4000), P(4500, 4000)] },
    };
    const ramp: FloorShape = { kind: "ramp", from_z: 0, to_z: 150, dir_deg: 0 };
    const xs = (target: string | undefined) =>
      painted(withLevel(ramp, { zones: half }))
        .filter((p) => p.solid.entity === "f1" && p.face !== "bottom" && p.target === target)
        .flatMap((p) => Array.from(p.position).filter((_, i) => i % 3 === 0));
    expect(Math.min(...xs("z1"))).toBeCloseTo(4.5, 3);
    expect(Math.max(...xs(undefined))).toBeCloseTo(4.5, 3);
  });

  it("the drop of a sunken floor goes with the zone of the floor above it", () => {
    const left = {
      z1: { ...zones.z1, polygon: [P(0, 0), P(3000, 0), P(3000, 4000), P(0, 4000)] },
    };
    const drop = painted(withLevel({ kind: "flat", z: -200 }, { zones: left })).filter(
      (p) =>
        p.solid.entity === "r1" &&
        p.face !== "top" &&
        p.face !== "bottom" &&
        Array.from(p.position).every((v, i) => i % 3 !== 0 || Math.abs(v - 3) < 0.001),
    );
    expect(drop.length).toBeGreaterThan(0);
    expect(new Set(drop.map((p) => p.target))).toEqual(new Set(["z1"]));
  });

  it("what was chosen for the platform itself goes over its zone", () => {
    const plan = withLevel(RAISED, { zones, finishes: { f1: { material: "cobre" } } });
    const context = patchContext(plan);
    const [solid] = all(plan, "f1") as [Solid];
    const tops = solidPatches(solid, sceneOf(plan), context).filter((p) => p.face === "top");
    expect(tops.map((p) => p.material.key)).toEqual(["cobre"]);
  });
});
