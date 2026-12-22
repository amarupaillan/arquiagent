import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { emptyScene, heightAt, insidePolygon, planSolids, spacesOf } from "@arquiagent/scene-core";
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
      expect(spacesOf(plan).some((s) => insidePolygon(at, s.inside))).toBe(true);
      const over = planSolids(plan).solids.flatMap(({ entity_type, shape }) =>
        entity_type === "ceiling" && shape.kind === "prism" && insidePolygon(at, shape.footprint)
          ? [shape.bottom ? heightAt(shape.bottom, at) : shape.z0]
          : [],
      );
      expect(center[1] * 1000).toBeLessThan(Math.min(...over));
      expect(center[1] * 1000).toBeGreaterThan(Math.min(...over) - 400);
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

describe("panels hang from the ceiling that is seen", () => {
  const zoned = (h: number, x1: number): PlanDoc => {
    const plan = load("cocina-simple");
    const { inside } = spacesOf(plan)[0]!;
    const [xs, ys] = [inside.map((p) => p.x), inside.map((p) => p.y)];
    const [x0, y0, y1] = [Math.min(...xs) - 60, Math.min(...ys) - 60, Math.max(...ys) + 60];
    const to = x0 + (Math.max(...xs) + 60 - x0) * x1;
    const polygon = [{ x: x0, y: y0 }, { x: to, y: y0 }, { x: to, y: y1 }, { x: x0, y: y1 }]; // prettier-ignore
    return {
      ...plan,
      ceilings: { ...plan.ceilings, z9: { id: "z9", polygon, shape: { kind: "flat", h } } },
    };
  };
  const heights = (plan: PlanDoc): number[] => {
    const { lights } = planPhoto(plan, emptyScene("x"), { camera: middle(plan), textureSize: 16 });
    return [...new Set(lights.map((l) => Math.round(l.center[1] * 1000)))].sort();
  };

  it("under a lowered one and under a raised one", () => {
    expect(heights(zoned(2200, 1))).toEqual([2185]);
    expect(heights(zoned(3400, 1))).toEqual([3385]);
  });

  it("each side of a step at its own height", () => {
    const { height } = spacesOf(load("cocina-simple"))[0]!;
    expect(heights(zoned(3400, 0.5))).toEqual([height - 15, 3385]);
  });
});
