import { emptyPlan, type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import fc from "fast-check";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { buildModel, locateSculta } from "../src/engine/index.ts";
import { meshSolid, meshVolume, openEdges } from "../src/mesh.ts";
import { polygonArea } from "../src/polygon.ts";
import { ceilingProfile, heightAtU } from "../src/profile.ts";
import { equipmentBox, planSolids, wallSpaces } from "../src/solids.ts";
import type { Phase, PrismShape, Solid, Vec2 } from "../src/types.ts";

/** Many random cases: on a busy machine they pass the default 5 s. */
const SLOW = 30_000;

const load = (name: string): PlanDoc => {
  const read = readPlan(
    JSON.parse(
      readFileSync(new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url), "utf8"),
    ),
  );
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};

const NAMES = ["cocina-simple", "cocina-en-l", "comedor-boveda"] as const;
const PHASES: Phase[] = ["today", "works", "design"];
const find = (solids: readonly Solid[], id: string): Solid => {
  const solid = solids.find((s) => s.id === id);
  if (solid === undefined) throw new Error(`no ${id} in ${solids.map((s) => s.id).join(" ")}`);
  return solid;
};
const volume = (solid: Solid): number => meshVolume(meshSolid(solid));
const m3 = 1e9;
const hasSculta = (): boolean => {
  try {
    locateSculta();
    return true;
  } catch {
    return false;
  }
};

const room = (w: number, d: number, extra: Partial<PlanDoc> = {}): PlanDoc => ({
  ...emptyPlan(),
  level: { ceiling_h: 2400 },
  walls: {
    w1: { id: "w1", a: { x: 0, y: 0 }, b: { x: w, y: 0 }, thickness: 150, kind: "existing" },
    w2: { id: "w2", a: { x: w, y: 0 }, b: { x: w, y: d }, thickness: 150, kind: "existing" },
    w3: { id: "w3", a: { x: w, y: d }, b: { x: 0, y: d }, thickness: 150, kind: "existing" },
    w4: { id: "w4", a: { x: 0, y: d }, b: { x: 0, y: 0 }, thickness: 150, kind: "existing" },
  },
  ...extra,
});

describe("every solid of the sample plans", () => {
  for (const name of NAMES) {
    for (const phase of PHASES) {
      it(`${name} (${phase}) is closed, faces out and has unique names`, () => {
        const { solids } = planSolids(load(name), { phase });
        expect(solids.length).toBeGreaterThan(5);
        expect(new Set(solids.map((s) => s.id)).size).toBe(solids.length);
        for (const solid of solids) {
          const mesh = meshSolid(solid);
          expect(openEdges(mesh), solid.id).toBe(0);
          expect(meshVolume(mesh), solid.id).toBeGreaterThan(0);
        }
      });
    }
  }
});

describe("walls", () => {
  it("four walls make a ring with no overlap and no notch", () => {
    const { solids, warnings } = planSolids(room(5000, 4000));
    const walls = solids.filter((s) => s.entity_type === "wall");
    const total = walls.reduce((sum, s) => sum + volume(s), 0);
    expect(total).toBeCloseTo((5150 * 4150 - 4850 * 3850) * 2400, -3);
    expect(warnings).toEqual([]);
  });

  it("a partition stops at the face of the wall it reaches", () => {
    const plan = room(5000, 4000);
    plan.walls["w5"] = {
      id: "w5",
      a: { x: 2000, y: 0 },
      b: { x: 2000, y: 4000 },
      thickness: 100,
      kind: "new",
    };
    const wall = find(planSolids(plan).solids, "w5");
    expect(volume(wall)).toBeCloseTo(100 * (4000 - 150) * 2400, -3);
  });

  it("an opening takes exactly its own size", () => {
    const plan = room(5000, 4000, {
      openings: {
        p1: {
          id: "p1",
          wall_id: "w1",
          offset: 1000,
          width: 900,
          type: "door",
          sill: 0,
          head: 2000,
        },
        v1: {
          id: "v1",
          wall_id: "w1",
          offset: 2500,
          width: 1500,
          type: "window",
          sill: 1000,
          head: 2000,
        },
      },
    });
    const solid = volume(find(planSolids(room(5000, 4000)).solids, "w1"));
    const cut = volume(find(planSolids(plan).solids, "w1"));
    expect(solid - cut).toBeCloseTo((900 * 2000 + 1500 * 1000) * 150, -3);
  });

  it("openings that touch or overlap leave one hole", () => {
    const plan = room(5000, 4000, {
      openings: {
        p1: {
          id: "p1",
          wall_id: "w1",
          offset: 1000,
          width: 900,
          type: "door",
          sill: 0,
          head: 2000,
        },
        v1: {
          id: "v1",
          wall_id: "w1",
          offset: 1900,
          width: 600,
          type: "window",
          sill: 1000,
          head: 2000,
        },
        v2: {
          id: "v2",
          wall_id: "w1",
          offset: 2300,
          width: 600,
          type: "window",
          sill: 1200,
          head: 2200,
        },
      },
    });
    const wall = find(planSolids(plan).solids, "w1");
    expect(openEdges(meshSolid(wall))).toBe(0);
    const solid = volume(find(planSolids(room(5000, 4000)).solids, "w1"));
    const hole = 900 * 2000 + 600 * 1000 + 600 * 1000 - 200 * 800;
    expect(solid - volume(wall)).toBeCloseTo(hole * 150, -3);
  });

  it("an opening that does not fit is trimmed and told, not lost in silence", () => {
    const plan = room(5000, 4000, {
      openings: {
        p1: {
          id: "p1",
          wall_id: "w1",
          offset: 4500,
          width: 900,
          type: "door",
          sill: 0,
          head: 2390,
        },
      },
    });
    const { warnings, solids } = planSolids(plan);
    expect(warnings.map((w) => w.code)).toEqual(["OPENING_CLAMPED"]);
    expect(openEdges(meshSolid(find(solids, "w1")))).toBe(0);
  });

  it(
    "walls at any angle never overlap at the corner",
    () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 25, max: 335 }),
          fc.constantFrom(100, 150, 200),
          fc.constantFrom(100, 150, 200),
          (deg, t1, t2) => {
            const a = (deg * Math.PI) / 180;
            const plan = emptyPlan();
            plan.level.ceiling_h = 2400;
            plan.walls = {
              w1: { id: "w1", a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, thickness: t1, kind: "new" },
              w2: {
                id: "w2",
                a: { x: 0, y: 0 },
                b: { x: 3000 * Math.cos(a), y: 3000 * Math.sin(a) },
                thickness: t2,
                kind: "new",
              },
            };
            const walls = planSolids(plan).solids.filter((s) => s.entity_type === "wall");
            for (const wall of walls) expect(openEdges(meshSolid(wall))).toBe(0);
            const [p, q] = walls.map((s) => (s.shape as PrismShape).footprint) as [Vec2[], Vec2[]];
            expect(overlapArea(p, q)).toBeLessThan(1500);
          },
        ),
        { numRuns: 60 },
      );
    },
    SLOW,
  );
});

/** Area shared by two outlines, by counting 15 mm cells. */
function overlapArea(p: readonly Vec2[], q: readonly Vec2[]): number {
  const inside = (o: readonly Vec2[], x: number, y: number): boolean => {
    let hit = false;
    for (let i = 0, j = o.length - 1; i < o.length; j = i, i += 1) {
      const [a, b] = [o[i] as Vec2, o[j] as Vec2];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  };
  let cells = 0;
  for (let x = -495; x < 500; x += 15) {
    for (let y = -495; y < 500; y += 15) if (inside(p, x, y) && inside(q, x, y)) cells += 1;
  }
  return cells * 225;
}

describe("ceilings", () => {
  it("walls follow a sloping ceiling", () => {
    const { solids } = planSolids(load("cocina-en-l"));
    const w6 = find(solids, "w6").shape as PrismShape;
    expect(w6.top).toBeDefined();
    const mesh = meshSolid(find(solids, "w6"));
    const zs = [...mesh.positions].filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeCloseTo(3200, 0);
  });

  it("a negative bulge is a vault that goes up", () => {
    const { ceilings } = load("comedor-boveda");
    const shape = ceilings["c1"]?.shape;
    if (shape?.kind !== "profile") throw new Error("not a profile");
    const profile = ceilingProfile(shape);
    expect(heightAtU(profile, 1800)).toBeCloseTo(2400 + 900, 0);
    expect(heightAtU(profile, 0)).toBe(2400);
  });

  it("the slab of a vault weighs its area by its thickness", () => {
    const { solids } = planSolids(load("comedor-boveda"));
    const slab = find(solids, "c1");
    expect(volume(slab)).toBeCloseTo(polygonArea((slab.shape as PrismShape).footprint) * 100, -4);
  });

  it("says when the height is not known", () => {
    const plan = room(3000, 3000, { level: {} });
    const { warnings, solids } = planSolids(plan);
    expect(warnings.map((w) => w.code)).toEqual(["CEILING_ASSUMED"]);
    expect(find(solids, "w1").assumed).toBe(true);
  });
});

describe("the L-shaped kitchen", () => {
  it("keeps every piece where the plan has it, not mirrored", () => {
    const { solids } = planSolids(load("cocina-en-l"), { equipment: equipmentBox });
    const fridge = meshSolid(find(solids, "e1")).positions;
    const xs = [...fridge].filter((_, i) => i % 3 === 0);
    const ys = [...fridge].filter((_, i) => i % 3 === 1);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([4000, 5400]);
    expect([Math.min(...ys), Math.max(...ys)].map(Math.round)).toEqual([0, 800]);
  });

  it("shows only what belongs to each view", () => {
    const ids = (phase: Phase): string[] =>
      planSolids(load("cocina-en-l"), { phase }).solids.map((s) => s.id);
    expect(ids("today")).toContain("w8");
    expect(ids("today")).not.toContain("w7");
    expect(ids("today")).not.toContain("s1");
    expect(ids("design")).toContain("w7");
    expect(ids("design")).not.toContain("w8");
    expect(ids("works")).toEqual(expect.arrayContaining(["w7", "w8", "s1"]));
    const before = find(
      planSolids(load("cocina-en-l"), { phase: "today", equipment: equipmentBox }).solids,
      "e1",
    );
    expect(Math.min(...[...meshSolid(before).positions].filter((_, i) => i % 3 === 1))).toBeCloseTo(
      3700,
    );
  });

  it("cuts the free edge of the soffit and leaves the ones on the wall square", () => {
    const soffit = find(planSolids(load("cocina-en-l")).solids, "s1").shape as PrismShape;
    expect(soffit.bevel).toEqual({ edges: [1], size: 40, kind: "chamfer" });
    expect(soffit.z0).toBeCloseTo(2100, 0);
  });

  it("knows which space sees each face of a wall", () => {
    const spaces = wallSpaces(load("cocina-en-l"));
    // w7 goes down the page between the kitchen (west) and the store (east).
    expect(spaces.get("w7:left")).toEqual(["r1"]);
    expect(spaces.get("w7:right")).toEqual(["r2"]);
  });
});

describe.skipIf(!hasSculta())("our mesh and the one from Sculta", () => {
  it.each(NAMES)("%s has the same pieces with the same volume", async (name) => {
    const out = mkdtempSync(join(tmpdir(), "maqueta-"));
    try {
      const plan = load(name);
      const { report } = await buildModel(plan, { outDir: out, formats: ["glb"] });
      expect(report.fallbacks).toEqual([]);
      const theirs = new Map(report.solids.map((s) => [s.id, s.volume]));
      for (const solid of planSolids(plan).solids) {
        const other = theirs.get(solid.id);
        expect(other, solid.id).toBeDefined();
        expect(Math.abs(volume(solid) / (other as number) - 1), solid.id).toBeLessThan(1e-3);
      }
    } finally {
      rmSync(out, { recursive: true });
    }
  });
});

describe("hash", () => {
  it("changes for the piece that moved and for no other", () => {
    const before = planSolids(load("cocina-simple")).solids;
    const plan = load("cocina-simple");
    const e1 = plan.equipment["e1"];
    if (e1 === undefined) throw new Error("no e1");
    e1.position = { x: e1.position.x + 100, y: e1.position.y };
    const after = planSolids(plan).solids;
    const changed = after.filter((s, i) => s.hash !== before[i]?.hash).map((s) => s.entity);
    expect(new Set(changed)).toEqual(new Set(["e1"]));
  });
});

interface Vault {
  w: number;
  d: number;
  dir: number;
  h0: number;
  h1: number;
  bulge: number;
  kind: "chamfer" | "round" | "square";
  at: number;
}

/** A room under a curved ceiling, with a soffit and a window on wall w1. */
function vaulted({ w, d, dir, h0, h1, bulge, kind, at }: Vault) {
  const plan = room(w, d);
  plan.spaces["r1"] = { id: "r1", name: "Cocina", anchor: { x: w / 2, y: d / 2 } };
  plan.ceilings["c1"] = {
    id: "c1",
    space_id: "r1",
    shape: {
      kind: "profile",
      origin: { x: w / 2, y: d / 2 },
      dir_deg: dir,
      points: [
        { u: -w / 3, h: h0, bulge },
        { u: w / 3, h: h1 },
      ],
    },
  };
  const x = 75 + (at / 100) * (w - 900);
  plan.soffits["s1"] = {
    id: "s1",
    polygon: [
      { x, y: 75 },
      { x: x + 700, y: 75 },
      { x: x + 700, y: 400 },
      { x: x + 350, y: 500 },
      { x: x + 350, y: 900 },
      { x, y: 900 },
    ],
    drop: 250,
    edge: { kind: kind as "chamfer", size: 60 },
  };
  plan.openings["v1"] = {
    id: "v1",
    wall_id: "w1",
    offset: x,
    width: 800,
    type: "window",
    sill: 900,
    head: 2600,
  };
  return plan;
}

function expectClosed(plan: PlanDoc): void {
  for (const solid of planSolids(plan).solids) {
    const mesh = meshSolid(solid);
    expect(openEdges(mesh), solid.id).toBe(0);
    expect(meshVolume(mesh), solid.id).toBeGreaterThan(0);
  }
}

// Found by the random test below (seed -1636322660): a very curved ceiling over a wall.
it("a very curved ceiling leaves every wall closed", () => {
  expectClosed(
    vaulted({
      w: 8771,
      d: 8952,
      dir: 48,
      h0: 2201,
      h1: 4196,
      bulge: -0.8949362061341698,
      kind: "chamfer",
      at: 0,
    }),
  );
});

describe("any soffit and any room", () => {
  it(
    "stays closed with worked edges, slopes and notches",
    () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1500, max: 9000 }),
          fc.integer({ min: 1500, max: 9000 }),
          fc.integer({ min: 0, max: 359 }),
          fc.integer({ min: 2200, max: 3000 }),
          fc.integer({ min: 2200, max: 4200 }),
          fc.double({ min: -0.9, max: 0.4, noNaN: true }),
          fc.constantFrom("chamfer", "round", "square"),
          fc.integer({ min: 0, max: 100 }),
          (w, d, dir, h0, h1, bulge, kind, at) => {
            expectClosed(vaulted({ w, d, dir, h0, h1, bulge, kind: kind as Vault["kind"], at }));
          },
        ),
        { numRuns: 150 },
      );
    },
    SLOW,
  );
});

it("a cubic metre is a cubic metre", () => {
  const plan = emptyPlan();
  plan.elements["k1"] = {
    id: "k1",
    type: "column",
    path: [{ x: 0, y: 0 }],
    section: { kind: "rect", w: 1000, d: 1000 },
    base_z: 0,
    height: 1000,
  };
  expect(volume(find(planSolids(plan).solids, "k1")) / m3).toBeCloseTo(1, 6);
});
