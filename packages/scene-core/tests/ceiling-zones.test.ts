import type { Ceiling } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { meshSolid, meshVolume, openEdges } from "../src/mesh.ts";
import { patchContext, solidPatches } from "../src/patches.ts";
import { emptyScene } from "../src/scene.ts";
import { planSolids, spacesAt } from "../src/solids.ts";
import type { Solid, Vec3 } from "../src/types.ts";
import { P, room, wallOf, zone } from "./room.ts";

const zones = (...all: Ceiling[]) => ({ ceilings: Object.fromEntries(all.map((c) => [c.id, c])) });
/** From one height to another along x, all over the room. */
const slope = (id: string, x0: number, x1: number, h0: number, h1: number): Ceiling => ({
  ...zone(id, x0, x1, h0),
  shape: {
    kind: "profile",
    origin: P(x0, 0),
    dir_deg: 0,
    points: [
      { u: 0, h: h0 },
      { u: x1 - x0, h: h1 },
    ],
  },
});
const codes = (plan: PlanDoc) => planSolids(plan).warnings.map((w) => w.code);
const part = (plan: PlanDoc, id: string): Solid =>
  planSolids(plan).solids.find((s) => s.id === id) as Solid;
const range = (solid: Solid): [number, number] => {
  const zs = [...meshSolid(solid).positions].filter((_, i) => i % 3 === 2);
  return [Math.min(...zs), Math.max(...zs)];
};

/** How many looks from inside the room get out of the building without touching anything. */
function leaks(plan: PlanDoc): number {
  const { solids } = planSolids(plan);
  const triangles = solids.flatMap((s) => {
    const mesh = meshSolid(s);
    expect(openEdges(mesh), s.id).toBe(0);
    expect(meshVolume(mesh), s.id).toBeGreaterThan(0);
    const at = (i: number): Vec3 => ({
      x: mesh.positions[i * 3] as number,
      y: mesh.positions[i * 3 + 1] as number,
      z: mesh.positions[i * 3 + 2] as number,
    });
    return Array.from({ length: mesh.indices.length / 3 }, (_, t) =>
      [0, 1, 2].map((k) => at(mesh.indices[t * 3 + k] as number)),
    ) as [Vec3, Vec3, Vec3][];
  });
  let out = 0;
  for (const [x, y] of [
    [700, 1900],
    [2900, 2100],
    [4300, 900],
    [5500, 3300],
  ] as const) {
    for (let i = 0; i < 700; i += 1) {
      // Directions spread evenly over the upper half.
      const z = 0.02 + (0.97 * (i + 0.5)) / 700;
      const turn = i * 2.399963;
      const r = Math.sqrt(1 - z * z);
      const d = { x: r * Math.cos(turn), y: r * Math.sin(turn), z };
      if (!triangles.some((t) => hits({ x, y, z: 1500 }, d, t))) out += 1;
    }
  }
  return out;
}

function hits(o: Vec3, d: Vec3, [a, b, c]: readonly [Vec3, Vec3, Vec3]): boolean {
  const minus = (p: Vec3, q: Vec3): Vec3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
  const cross = (p: Vec3, q: Vec3): Vec3 => ({
    x: p.y * q.z - p.z * q.y,
    y: p.z * q.x - p.x * q.z,
    z: p.x * q.y - p.y * q.x,
  });
  const dot = (p: Vec3, q: Vec3): number => p.x * q.x + p.y * q.y + p.z * q.z;
  const [e1, e2, t] = [minus(b, a), minus(c, a), minus(o, a)];
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-9) return false;
  const u = dot(t, h) / det;
  const q = cross(t, e1);
  const v = dot(d, q) / det;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 && dot(e2, q) / det > 0;
}

describe("the room stays closed under zones of ceiling", () => {
  it.each<[string, Ceiling[]]>([
    ["no zone", []],
    ["one raised", [zone("z1", 0, 3000, 3600)]],
    ["two raised side by side", [zone("z1", 0, 3000, 3600), zone("z2", 3000, 6000, 2600)]],
    ["the same, the other way round", [zone("z1", 0, 3000, 2600), zone("z2", 3000, 6000, 3600)]],
    ["two raised, one over the other", [zone("z1", 0, 3600, 3600), zone("z2", 3000, 6000, 2600)]],
    [
      "three steps",
      [zone("z1", 0, 2000, 2700), zone("z2", 2000, 4000, 3200), zone("z3", 4000, 6000, 3800)],
    ],
    ["one that starts under the ceiling and ends over it", [slope("z1", 1000, 5000, 1800, 3200)]],
    ["a slope beside a flat one", [slope("z1", 0, 3000, 2500, 3600), zone("z2", 3000, 6000, 2800)]],
    ["raised beside lowered", [zone("z1", 0, 3000, 3200), zone("z2", 3000, 6000, 2100)]],
  ])("%s", (_, all) => {
    expect(leaks(room(zones(...all)))).toBe(0);
  });

  it("tells about a wall with its own height that leaves the zone open", () => {
    const base = room(zones(zone("z1", 0, 6000, 3200)));
    const low = { ...base, walls: { ...base.walls, w1: { ...base.walls["w1"]!, height: 2400 } } };
    const found = planSolids(low).warnings.filter((w) => w.code === "WALL_SHORT");
    expect(found.map((w) => w.entity_ids)).toEqual([["w1"]]);
    expect(found[0]?.message).toBe(
      "El muro w1 llega a 2,40 m y el cielo está a 3,20 m: queda abierto arriba.",
    );
    expect(codes(base)).not.toContain("WALL_SHORT");
  });

  it("a low wall between two rooms is as it was drawn", () => {
    const base = room();
    const half = wallOf("w5", P(3000, 0), P(3000, 4000), { height: 1200 });
    expect(codes({ ...base, walls: { ...base.walls, w5: half } })).not.toContain("WALL_SHORT");
  });
});

describe("the ceiling that is seen at each place", () => {
  const window = (offset: number) => ({
    openings: {
      o1: { id: "o1", wall_id: "w1", type: "window", offset, width: 1000, sill: 1000, head: 2900 },
    } as unknown as PlanDoc["openings"],
  });

  it("a window does not go through the ceiling beside a raised zone", () => {
    const beside = room({ ...zones(zone("z1", 0, 2000, 3200)), ...window(4000) });
    expect(range(part(beside, "o1/glass"))[1]).toBeLessThan(2400);
    expect(codes(beside)).toContain("OPENING_CLAMPED");
    const under = room({ ...zones(zone("z1", 0, 2000, 3200)), ...window(500) });
    expect(range(part(under, "o1/glass"))[1]).toBeGreaterThan(2800);
    expect(codes(under)).not.toContain("OPENING_CLAMPED");
  });

  it("a soffit across a step covers the step and is seen from both sides", () => {
    const soffits = {
      s1: { id: "s1", drop: 300, polygon: [P(2000, 0), P(3900, 0), P(3900, 600), P(2000, 600)] },
    } as unknown as PlanDoc["soffits"];
    const plan = room({ ...zones(zone("z1", 0, 3000, 3000)), soffits });
    expect(range(part(plan, "s1"))).toEqual([2100, 3000]);
  });

  it("where two zones overlap the lowest is the one that is seen, whatever its name", () => {
    const oven = {
      e1: {
        id: "e1",
        label: "Horno",
        kind: "oven",
        position: P(3000, 2000),
        rotation: 0,
        footprint: { w: 800, d: 800 },
        height: 3000,
      },
    } as unknown as PlanDoc["equipment"];
    for (const [high, low] of [
      ["z1", "z2"],
      ["z2", "z1"],
    ] as const) {
      const all = zones(zone(high, 0, 6000, 3600), zone(low, 2000, 4000, 2100));
      expect(codes(room({ ...all, equipment: oven }))).toContain("CLASH");
    }
  });
});

describe("walls inside a room", () => {
  const painted = (extra: PlanDoc["walls"], id: string) => {
    const base = room();
    const plan = { ...base, walls: { ...base.walls, ...extra } };
    const scene = {
      ...emptyScene("x"),
      materials: { "r1:walls": { material: "ceramica_blanca_20x20" } },
    };
    const patches = solidPatches(part(plan, id), scene, patchContext(plan));
    const sides = patches.filter((p) => p.face !== "top" && p.face !== "bottom");
    return { plan, plain: sides.filter((p) => p.assumed).map((p) => p.face), sides };
  };

  it("a partition that ends in the room is tiled on both faces and its end", () => {
    const { plan, plain } = painted({ w5: wallOf("w5", P(3000, 0), P(3000, 2000)) }, "w5");
    expect(plain.filter((f) => f === "left" || f === "right" || f === "end")).toEqual([]);
    for (const face of ["left", "right"]) {
      expect(spacesAt(plan, { entity_id: "w5", face, point: P(3000, 1000) })).toEqual(["r1"]);
    }
  });

  it("and so is one that touches no other", () => {
    const { plain, sides } = painted({ w5: wallOf("w5", P(2000, 2000), P(4000, 2000)) }, "w5");
    expect(sides.length).toBeGreaterThan(0);
    expect(plain).toEqual([]);
  });

  it("the outer face of the room is still nobody's", () => {
    const { plain } = painted({}, "w1");
    expect(plain.length).toBeGreaterThan(0);
  });
});
