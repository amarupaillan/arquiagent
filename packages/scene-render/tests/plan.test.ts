import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { emptyScene, planSolids, spacesOf } from "@arquiagent/scene-core";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderStill } from "../src/index.ts";
import { planPhoto } from "../src/plan.ts";

const load = (name: string): PlanDoc => {
  const url = new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url);
  const read = readPlan(JSON.parse(readFileSync(url, "utf8")));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const middle = (plan: PlanDoc) => {
  const { inside, floor_z } = spacesOf(plan)[0]!;
  const mean = (k: "x" | "y") => inside.reduce((sum, p) => sum + p[k], 0) / inside.length;
  const position = { x: mean("x"), y: mean("y"), z: floor_z + 1600 };
  return { position, target: { ...position, y: position.y - 1000 }, fov_deg: 62 };
};

describe.each(["cocina-en-l", "cocina-simple", "comedor-boveda"])("photo of %s", (name) => {
  const plan = load(name);
  const photo = planPhoto(plan, emptyScene(name), { camera: middle(plan), textureSize: 64 });

  it("has the whole model, in metres and with y up", () => {
    const { positions, uvs, material } = photo.triangles;
    expect(material.length).toBe(positions.length / 9);
    expect(uvs!.length).toBe((positions.length / 9) * 6);
    expect(Math.max(...material)).toBe(photo.materials.length - 1);
    expect(positions.every(Number.isFinite)).toBe(true);
    const heights = positions.filter((_, i) => i % 3 === 1);
    expect(heights.reduce((a, b) => Math.max(a, b))).toBeLessThan(6);
  });

  it("hangs its panels inside the spaces, pointing down", () => {
    expect(photo.lights.length).toBeGreaterThan(0);
    for (const { center, u, v } of photo.lights) {
      expect(u[2] * v[0] - u[0] * v[2]).toBeLessThan(0);
      const at = { x: center[0] * 1000, y: center[2] * 1000 };
      const space = spacesOf(plan).find((s) => {
        const xs = s.inside.map((p) => p.x);
        const ys = s.inside.map((p) => p.y);
        return at.x > Math.min(...xs) && at.x < Math.max(...xs) && at.y > Math.min(...ys) && at.y < Math.max(...ys); // prettier-ignore
      })!;
      expect(center[1] * 1000).toBeLessThan(space.floor_z + space.height);
    }
  });

  it("opens a portal in each outside window", () => {
    const windows = Object.values(plan.openings).filter((o) => o.type === "window");
    expect(photo.portals!.length).toBeGreaterThanOrEqual(windows.length);
    expect(photo.sun !== undefined).toBe(photo.portals!.length > 0);
  });

  it("does not come out dark or burnt", async () => {
    const { rgba } = await renderStill(photo, { width: 48, height: 32, spp: 8 });
    let sum = 0;
    for (let i = 0; i < rgba.length; i += 4) sum += rgba[i + 1]!;
    expect(sum / (rgba.length / 4)).toBeGreaterThan(80);
    expect(sum / (rgba.length / 4)).toBeLessThan(225);
  }, 30_000);
});

it("shows the finishes that were chosen", () => {
  const plan = load("cocina-simple");
  const camera = middle(plan);
  const space = spacesOf(plan)[0]!.id;
  const scene = { ...emptyScene("x"), materials: { [`${space}:floor`]: { material: "vidrio" } } };
  const floors = planSolids(plan).solids.filter((s) => s.entity_type === "floor").length;
  expect(floors).toBeGreaterThan(0);
  const before = planPhoto(plan, emptyScene("x"), { camera, textureSize: 16 });
  const after = planPhoto(plan, scene, { camera, textureSize: 16 });
  const glass = (p: typeof before): number =>
    [...p.triangles.material].filter((m) => (p.materials[m]!.opacity ?? 1) < 1).length;
  expect(glass(after)).toBeGreaterThan(glass(before));
});
