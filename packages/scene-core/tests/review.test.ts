import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { buildModel } from "../src/engine/index.ts";
import { meshSolid, meshVolume, openEdges } from "../src/mesh.ts";
import { patchContext, solidPatches } from "../src/patches.ts";
import { insidePolygon } from "../src/polygon.ts";
import { applySceneOps } from "../src/scene-ops.ts";
import { emptyScene, targetParts } from "../src/scene.ts";
import { planSolids, spacesAt, spacesOf } from "../src/solids.ts";
import { finishTalk, heightIn, type Picked, pickedAt } from "../src/talk/index.ts";
import type { Vec2 } from "../src/types.ts";
import { NO_SCULTA } from "./engine/samples.ts";

/** What the independent review of 2026-12-22 found, one test for each thing. */

const wall = (id: string, a: Vec2, b: Vec2, extra: Partial<Wall> = {}): Wall => ({
  id,
  a,
  b,
  thickness: 100,
  kind: "existing",
  ...extra,
});
const P = (x: number, y: number): Vec2 => ({ x, y });
const plan = (parts: Partial<PlanDoc>): PlanDoc =>
  ({
    version: 2,
    units: "mm",
    level: { ceiling_h: 2400 },
    walls: {},
    openings: {},
    spaces: {},
    ceilings: {},
    soffits: {},
    elements: {},
    equipment: {},
    dimensions: {},
    notes: {},
    facts: {},
    ...parts,
  }) as unknown as PlanDoc;
const ROOM = {
  w1: wall("w1", P(0, 0), P(4000, 0)),
  w2: wall("w2", P(4000, 0), P(4000, 3000)),
  w3: wall("w3", P(4000, 3000), P(0, 3000)),
  w4: wall("w4", P(0, 3000), P(0, 0)),
};
const SPACE = { sp1: { id: "sp1", name: "Cocina", use: "kitchen", anchor: P(2000, 1500) } };
const soffit = (polygon: Vec2[], drop = 300) => ({ s1: { id: "s1", polygon, drop } });
const closed = (p: PlanDoc, phase?: "works"): void => {
  for (const s of planSolids(p, phase ? { phase } : {}).solids) {
    expect(openEdges(meshSolid(s)), s.id).toBe(0);
    expect(meshVolume(meshSolid(s)), s.id).toBeGreaterThan(0);
  }
};
const codes = (p: PlanDoc) => planSolids(p).warnings.map((w) => `${w.code} ${w.entity_ids[0]}`);

describe("one bad piece never takes the others with it", () => {
  it.each<[string, Partial<PlanDoc>, string]>([
    [
      "a soffit that crosses itself",
      { soffits: soffit([P(500, 500), P(1500, 1500), P(1500, 500), P(500, 1600)]) as never },
      "SKIPPED s1",
    ],
    [
      "a soffit in a line",
      { soffits: soffit([P(500, 500), P(900, 500), P(1500, 500)]) as never },
      "SKIPPED s1",
    ],
    [
      "a soffit that does not come down",
      { soffits: soffit([P(500, 500), P(1500, 500), P(1500, 900)], 0) as never },
      "SKIPPED s1",
    ],
    [
      "a wall drawn twice",
      { walls: { ...ROOM, w9: wall("w9", P(4000, 0), P(0, 0)) } },
      "SKIPPED w9",
    ],
    ["a wall of no length", { walls: { ...ROOM, w9: wall("w9", P(9, 9), P(9, 9)) } }, "SKIPPED w9"],
    [
      "a door without its wall",
      { openings: { d1: { id: "d1", wall_id: "nope", offset: 0, width: 800, type: "door" } } },
      "SKIPPED d1",
    ],
  ])("%s", (_, parts, warning) => {
    const p = plan({ walls: ROOM, spaces: SPACE as never, ...parts });
    expect(codes(p)).toEqual([warning]);
    expect(planSolids(p).solids.filter((s) => s.id.startsWith("w"))).toHaveLength(4);
    expect(spacesOf(p)).toHaveLength(1);
    closed(p);
  });

  it("two pieces with the same name are both there", () => {
    const p = plan({
      walls: { ...ROOM, "d1/leaf": wall("d1/leaf", P(6000, 0), P(8000, 0)) },
      openings: { d1: { id: "d1", wall_id: "w1", offset: 1000, width: 800, type: "door" } },
    });
    const ids = planSolids(p).solids.map((s) => s.id);
    expect(ids).toContain("d1/leaf");
    expect(ids).toContain("d1/leaf~2");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a ceiling under its floor is told and lifted", () => {
    const spaces = { sp1: { ...SPACE.sp1, floor_z: 3000 } } as never;
    const p = plan({ walls: ROOM, spaces });
    expect(codes(p)).toEqual(["CLASH sp1"]);
    closed(p);
  });
});

it("the old door and the new one overlap without breaking the wall", () => {
  const door = { wall_id: "w1", type: "door" } as const;
  const p = plan({
    walls: ROOM,
    openings: {
      d1: { ...door, id: "d1", offset: 1000, width: 800, head: 2000, state: "demolish" },
      d2: { ...door, id: "d2", offset: 1400, width: 900, head: 2100, state: "new" },
    } as never,
  });
  closed(p, "works");
  const w1 = planSolids(p, { phase: "works" }).solids.find((s) => s.id === "w1")!;
  const hole = 800 * 2000 + 900 * 2100 - 400 * 2000;
  expect(meshVolume(meshSolid(w1))).toBeCloseTo((4000 * 2400 - hole) * 100, -4);
});

it("heights are measured from the floor of the space", () => {
  const at = (floor_z: number) =>
    planSolids(
      plan({
        level: { ceiling_h: 3400 } as never,
        walls: ROOM,
        spaces: { sp1: { ...SPACE.sp1, floor_z } } as never,
        openings: { d1: { id: "d1", wall_id: "w1", offset: 1000, width: 800, type: "door" } },
        equipment: {
          e1: {
            id: "e1",
            label: "Mesón",
            footprint: { w: 900, d: 600 },
            position: P(2000, 1500),
            rotation: 0,
            provisional: false,
            height: 900,
          },
        } as never,
      }),
    ).solids.map((s) => {
      const z = meshSolid(s).positions.filter((_, i) => i % 3 === 2);
      return { id: s.id, z0: Math.min(...z), z1: Math.max(...z) };
    });
  const base = at(0);
  for (const floor of [-500, 300, 1000]) {
    for (const [i, s] of at(floor).entries()) {
      if (!/^(d1|e1)/.test(s.id)) continue;
      expect(s.z0 - base[i]!.z0, s.id).toBeCloseTo(floor, 3);
      expect(s.z1 - base[i]!.z1, s.id).toBeCloseTo(floor, 3);
    }
  }
});

describe("a wall that runs past two spaces", () => {
  const p = plan({
    walls: {
      n: wall("n", P(0, 0), P(6000, 0)),
      e: wall("e", P(6000, 0), P(6000, 3000)),
      s: wall("s", P(6000, 3000), P(0, 3000)),
      w: wall("w", P(0, 3000), P(0, 0)),
      m: wall("m", P(3000, 0), P(3000, 3000)),
    },
    spaces: {
      sp1: { ...SPACE.sp1, anchor: P(1500, 1500) },
      sp2: { ...SPACE.sp1, id: "sp2", name: "Bodega", anchor: P(4500, 1500) },
    } as never,
  });

  it("gets the finish of each one in its part", () => {
    const scene = {
      ...emptyScene("x"),
      materials: {
        "sp1:walls": { material: "azulejo_metro_verde" },
        "sp2:walls": { material: "ceramica_blanca_20x20", up_to_z: 2000 },
      },
    };
    const north = planSolids(p).solids.find((s) => s.id === "n")!;
    const patches = solidPatches(north, scene, patchContext(p)).filter((x) => x.face === "left");
    const span = (key: string) => {
      const xs = patches
        .filter((x) => x.material.key === key)
        .flatMap((x) => [...x.position.filter((_, i) => i % 3 === 0)]);
      return [Math.min(...xs), Math.max(...xs)];
    };
    expect(span("azulejo_metro_verde")[1]).toBeCloseTo(3, 5);
    expect(span("ceramica_blanca_20x20")[0]).toBeCloseTo(3, 5);
  });

  it("says which space is the one that was touched", () => {
    const hit = (x: number) => ({
      entity_id: "n",
      face: "left" as const,
      point: { x, y: 50, z: 1 },
    });
    expect(spacesAt(p, hit(1000))).toEqual(["sp1"]);
    expect(spacesAt(p, hit(5000))).toEqual(["sp2"]);
    expect(pickedAt(p, hit(5000))?.spaces).toEqual(["sp2"]);
  });
});

it("a room that nobody named can have finishes", () => {
  const p = plan({ walls: ROOM });
  const id = spacesOf(p)[0]!.id;
  expect(id).toMatch(/^room:/);
  const op = { op: "finish.set", target: `${id}:floor`, finish: { material: "roble" } } as const;
  expect(applySceneOps(emptyScene("x"), [op]).ok).toBe(true);
  expect(targetParts(`${id}:floor`)).toEqual({ piece: id, slot: "floor" });
  expect(targetParts("a:b")).toEqual({ piece: "a:b" });
});

describe("what people say", () => {
  const touched: Picked = { entity_id: "w1", entity_type: "wall", face: "left", spaces: ["r1"] };
  const tiled = {
    ...emptyScene("x"),
    materials: { "w1:left": { material: "ceramica_gris_30x60" } },
  };
  const say = (phrase: string, picked: Picked = touched, scene = emptyScene("x")) =>
    finishTalk(phrase, { scene, picked, space: "r1" });

  it.each([
    "ponga un mesón de acero inoxidable acá",
    "ponga una campana de acero inoxidable",
    "levante un muro de hormigón",
    "coloque un lavaplatos de acero inoxidable",
    "traslade el lavaplatos de acero inoxidable a la pared norte",
    "quite la puerta",
    "quite este equipo",
    "quite ese muro",
    "suba la campana de acero",
  ])("is an order for the plan: %s", (phrase) => {
    expect(say(phrase, touched, tiled)).toBeUndefined();
  });

  it.each<[string, string, string]>([
    ["cerámica blanca 20x20 hasta el cielo", "w1:left", "ceramica_blanca_20x20"],
    ["cerámica blanca 20x20 desde el piso hasta el techo", "w1:left", "ceramica_blanca_20x20"],
    ["póngale cerámica blanca 20x20 a la pared de la esquina", "w1:left", "ceramica_blanca_20x20"],
    ["cambie la cerámica por pintura blanca", "w1:left", "pintura_blanca"],
    ["en vez de cerámica, pintura blanca", "w1:left", "pintura_blanca"],
    ["pintura blanca sin brillo", "w1:left", "pintura_blanca"],
    ["no quiero cerámica, ponga pintura blanca", "w1:left", "pintura_blanca"],
  ])("%s", (phrase, target, material) => {
    const answer = say(phrase);
    expect(answer).toMatchObject({ kind: "ops", ops: [{ target, finish: { material } }] });
    expect(answer?.kind === "ops" && answer.ops[0]).not.toHaveProperty("finish.up_to_z");
  });

  it.each([
    "sáquele la cerámica",
    "saque la cerámica",
    "quite los azulejos",
    "déjelo sin cerámica",
  ])("takes it off: %s", (phrase) => {
    expect(say(phrase, touched, tiled)).toMatchObject({ ops: [{ op: "finish.clear" }] });
  });

  it("does nothing when told not to", () => {
    expect(say("no le ponga cerámica blanca 20x20")).toMatchObject({
      kind: "question",
      options: [],
    });
  });

  it("moves the edge of the finish that is there", () => {
    expect(say("súbale la cerámica hasta 2,40", touched, tiled)).toMatchObject({
      ops: [{ target: "w1:left", finish: { material: "ceramica_gris_30x60", up_to_z: 2400 } }],
    });
    expect(say("súbale la cerámica blanca 20x20 hasta 2,40")).toMatchObject({
      ops: [{ finish: { material: "ceramica_blanca_20x20", up_to_z: 2400 } }],
    });
  });

  it("asks how high when it did not understand", () => {
    const answer = say("cerámica blanca 20x20 hasta media altura");
    expect(answer).toMatchObject({ kind: "question", text: "¿Hasta qué altura?" });
    expect(answer?.kind === "question" && answer.options).toHaveLength(4);
  });

  it.each([
    ["ciento ochenta", 1800],
    ["doscientos diez", 2100],
    ["2 metros y medio", 2500],
    ["dos metros y medio", 2500],
    ["media altura", undefined],
  ])("height: %s", (text, mm) => {
    expect(heightIn(text)).toBe(mm);
  });
});

it.skipIf(NO_SCULTA)(
  "a rectangular duct that climbs is a duct in the file too, not its box",
  async () => {
    const p = plan({
      walls: ROOM,
      elements: {
        e1: {
          id: "e1",
          type: "duct",
          path: [
            { x: 800, y: 600, z: 500 },
            { x: 2500, y: 1600, z: 2000 },
          ],
          section: { kind: "rect", w: 300, d: 200 },
          base_z: 0,
        },
      } as never,
    });
    const outDir = mkdtempSync(join(tmpdir(), "duct-"));
    try {
      const { report } = await buildModel(p, { outDir, formats: ["glb"] });
      expect(report.fallbacks).toEqual([]);
    } finally {
      rmSync(outDir, { recursive: true });
    }
  },
  30_000,
);

describe("a zone of ceiling higher than its room", () => {
  const zone = (polygon: Vec2[], h: number): PlanDoc =>
    plan({
      walls: ROOM,
      spaces: SPACE as never,
      ceilings: { c1: { id: "c1", polygon, shape: { kind: "flat", h } } } as never,
    });
  const square = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
    P(x0, y0),
    P(x1, y0),
    P(x1, y1),
    P(x0, y1),
  ];
  /** Heights where the vertical line through a point meets the ceilings from below. */
  const under = (p: PlanDoc, at: Vec2): number =>
    Math.min(
      ...planSolids(p)
        .solids.filter((s) => s.entity_type === "ceiling")
        .flatMap(({ shape }) =>
          shape.kind === "prism" && insidePolygon(at, shape.footprint) ? [shape.z0] : [],
        ),
    );
  const top = (p: PlanDoc, id: string): number => {
    const shape = planSolids(p).solids.find((s) => s.id === id)?.shape;
    return shape?.kind === "prism" ? shape.z1 : Number.NaN;
  };

  it("opens the room ceiling and closes the sides up to it", () => {
    const p = zone(square(1000, 1000, 2000, 2000), 3000);
    expect(under(p, P(1500, 1500))).toBe(3000);
    expect(under(p, P(500, 500))).toBe(2400);
    const around = planSolids(p).solids.filter((s) => s.entity === "sp1" && /ceiling/.test(s.id));
    expect(around).toHaveLength(2);
    expect(around.every((s) => s.shape.kind === "prism" && s.shape.z1 === 3000)).toBe(true);
    expect(top(p, "w1")).toBe(2400);
    closed(p);
  });

  it("raises the walls it reaches, and only those", () => {
    const p = zone(square(50, 50, 3950, 1500), 3000);
    expect(["w1", "w2", "w3", "w4"].map((id) => top(p, id))).toEqual([3000, 3000, 2400, 3000]);
    expect(under(p, P(2000, 700))).toBe(3000);
    expect(under(p, P(2000, 2500))).toBe(2400);
    // No strip of ceiling is left inside the taller walls.
    expect(under(p, P(20, 1000))).toBe(Infinity);
    closed(p);
  });

  it("covering the whole room leaves only the zone", () => {
    const p = zone(square(-50, -50, 4050, 3050), 3000);
    expect(planSolids(p).solids.filter((s) => s.entity_type === "ceiling")).toHaveLength(1);
    closed(p);
  });

  it("a lower one hangs under a ceiling that stays whole", () => {
    const p = zone(square(1000, 1000, 2000, 2000), 2200);
    expect(planSolids(p).solids.filter((s) => s.entity_type === "ceiling")).toHaveLength(2);
    expect(under(p, P(1500, 1500))).toBe(2200);
    expect(top(p, "sp1/ceiling")).toBeLessThan(3000);
  });

  it("is painted with the ceiling of its space", () => {
    expect(spacesOf(zone(square(1000, 1000, 2000, 2000), 3000))[0]?.ceilings).toEqual([
      "sp1",
      "c1",
    ]);
  });
});

describe("walls that run into each other", () => {
  const seen = (walls: Record<string, Wall>, phase: "today" | "works" | "design" = "design") =>
    planSolids(plan({ walls }), { phase })
      .warnings.filter((w) => w.code === "WALLS_CROSS")
      .map((w) => w.entity_ids.join("+"));
  const with5 = (a: Vec2, b: Vec2, extra: Partial<Wall> = {}) => ({
    ...ROOM,
    w5: wall("w5", a, b, extra),
  });

  it.each<[string, Record<string, Wall>, string[]]>([
    ["a room", ROOM, []],
    ["a wall from side to side", with5(P(2000, 0), P(2000, 3000)), []],
    ["one that stops at the face", with5(P(2000, 50), P(2000, 2950)), []],
    ["one that goes a little too far inside the other", with5(P(2000, -45), P(2000, 3000)), []],
    ["one that goes out through the other", with5(P(2000, -400), P(2000, 3000)), ["w1+w5"]],
    ["one through both", with5(P(2000, -400), P(2000, 3400)), ["w1+w5", "w3+w5"]],
    ["one lying on another", with5(P(1000, 20), P(3000, 20)), ["w1+w5"]],
    ["one that goes on in line", with5(P(4000, 0), P(6000, 0)), []],
    ["one beside another, face to face", with5(P(1000, 100), P(3000, 100)), []],
    ["a sharp corner", with5(P(0, 0), P(3000, 900)), []],
  ])("%s", (_, walls, expected) => {
    expect(seen(walls)).toEqual(expected);
  });

  it("says so in words the person can act on", () => {
    const walls = with5(P(2000, -400), P(2000, 3000));
    const { warnings } = planSolids(plan({ walls }));
    expect(warnings.find((w) => w.code === "WALLS_CROSS")?.message).toBe(
      "Dos muros se cruzan. En 3D quedan uno dentro del otro: corte uno de los dos en el cruce.",
    );
  });

  it("never says the id of a piece, which only the program knows", () => {
    const sound = plan({ walls: with5(P(2000, -400), P(2000, 3000)) });
    const wall = Object.values(sound.walls)[0]!;
    const broken = {
      ...sound,
      walls: { ...sound.walls, "wall-copy": { ...wall, id: "wall-copy" } },
      soffits: {
        "soffit-9": {
          id: "soffit-9",
          polygon: [P(500, 500), P(1500, 500), P(1500, 1500)],
          drop: 0,
          edge: [0, 1],
          state: "existing",
        },
      },
    } as unknown as PlanDoc;
    const { warnings } = planSolids(broken);
    expect(new Set(warnings.map((w) => w.code))).toEqual(new Set(["WALLS_CROSS", "SKIPPED"]));
    for (const w of warnings)
      for (const id of w.entity_ids)
        expect(w.message).not.toMatch(new RegExp(`(^|\\W)${id}(\\W|$)`));
  });

  it("the one that goes and the one that comes are never there together", () => {
    const walls = {
      ...with5(P(2000, -400), P(2000, 3000), { kind: "new" }),
      w1: wall("w1", P(0, 0), P(4000, 0), { kind: "demolish" }),
    };
    expect(seen(walls, "works")).toEqual([]);
  });
});
