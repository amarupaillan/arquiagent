import { describe, expect, it } from "vitest";
import { createBsdf } from "../src/bsdf.ts";
import { renderLinear } from "../src/render.ts";
import type { RenderOptions, RenderScene } from "../src/types.ts";
import { boxQuads, matte, mean, quads, random } from "./helpers.ts";

const raw: RenderOptions = { width: 24, height: 16, clamp: false, denoise: false, workers: 2 };

describe("light transport", () => {
  it("furnace: a closed glowing box shows e / (1 - albedo) everywhere", async () => {
    const scene: RenderScene = {
      triangles: quads(boxQuads([0, 0, 0], [2, 2, 2])),
      materials: [{ ...matte(0.5), emissive: [1, 1, 1] }],
      lights: [],
      camera: { position: [1, 1, 1.7], target: [1, 0.9, 0], fov_deg: 60 },
    };
    const { linear } = await renderLinear(scene, { ...raw, spp: 128, max_bounces: 60 });
    expect(mean(linear)).toBeGreaterThan(2 * 0.99);
    expect(mean(linear)).toBeLessThan(2 * 1.01);
  });

  it("a panel of known size gives the analytic irradiance within 2 %", async () => {
    const [half, h, radiance, albedo] = [0.4, 1.5, 7, 0.6];
    const scene: RenderScene = {
      triangles: quads([
        [
          [-5, 0, -5],
          [-5, 0, 5],
          [5, 0, 5],
          [5, 0, -5],
        ],
      ]),
      materials: [matte(albedo)],
      // u x v points down.
      lights: [
        {
          center: [0, h, 0],
          u: [half * 2, 0, 0],
          v: [0, 0, half * 2],
          radiance: [radiance, radiance, radiance],
        },
      ],
      camera: { position: [0.9, 0.6, 0], target: [0, 0, 0], fov_deg: 0.2 },
    };
    const { linear } = await renderLinear(scene, { ...raw, spp: 256 });
    const a = half / Math.hypot(half, h);
    const b = Math.atan(half / Math.hypot(half, h));
    const irradiance = 4 * radiance * a * b; // four corner rectangles, 1/2 (a b + a b) each
    expect(Math.abs(mean(linear) / ((albedo * irradiance) / Math.PI) - 1)).toBeLessThan(0.02);
  });

  it("the sun and an open sky light a floor as calculated", async () => {
    const scene: RenderScene = {
      triangles: quads([
        [
          [-50, 0, -50],
          [-50, 0, 50],
          [50, 0, 50],
          [50, 0, -50],
        ],
      ]),
      materials: [matte(0.5)],
      lights: [],
      sky: { zenith: [1, 1, 1], horizon: [1, 1, 1], ground: [0, 0, 0] },
      sun: { direction: [0, 1, 1], irradiance: [4, 4, 4] },
      camera: { position: [0, 2, 2], target: [0, 0, 0], fov_deg: 10 },
    };
    const { linear } = await renderLinear(scene, { ...raw, spp: 64 });
    const want = (0.5 / Math.PI) * (Math.PI + 4 * Math.SQRT1_2);
    expect(Math.abs(mean(linear) / want - 1)).toBeLessThan(0.02);
  });

  it("window light is the same with and without the portal hint, and glass dims it a little", async () => {
    const wall = (x0: number, x1: number, y0: number, y1: number) =>
      [
        [x0, y0, 0],
        [x1, y0, 0],
        [x1, y1, 0],
        [x0, y1, 0],
      ] as const;
    const box = boxQuads([0, 0, 0], [3, 2.4, 3]).filter((_, i) => i !== 2);
    const room = quads([
      ...box,
      wall(0, 1, 0, 2.4),
      wall(2, 3, 0, 2.4),
      wall(1, 2, 0, 1),
      wall(1, 2, 2, 2.4),
    ]);
    const base: RenderScene = {
      triangles: room,
      materials: [matte(0.6), { color: [1, 1, 1], metalness: 0, roughness: 0, opacity: 0 }],
      lights: [],
      sky: { zenith: [3, 3, 3], horizon: [5, 5, 5], ground: [1, 1, 1] },
      camera: { position: [1.5, 1.2, 0.3], target: [1.5, 1, 3], fov_deg: 70 },
    };
    const portals = [{ center: [1.5, 1.5, 0], u: [1, 0, 0], v: [0, 1, 0] }] as const;
    const pane = quads([wall(1, 2, 1, 2)], 1);
    const glazed: RenderScene = {
      ...base,
      portals,
      triangles: {
        positions: new Float32Array([...room.positions, ...pane.positions]),
        material: new Uint32Array([...room.material, ...pane.material]),
      },
    };
    const go = async (s: RenderScene, spp: number) =>
      mean((await renderLinear(s, { ...raw, width: 32, height: 24, spp })).linear);
    const open = await go(base, 1024);
    const hinted = await go({ ...base, portals }, 128);
    const glass = await go(glazed, 128);
    expect(open).toBeGreaterThan(0.05);
    expect(Math.abs(hinted / open - 1)).toBeLessThan(0.03);
    expect(glass / hinted).toBeGreaterThan(0.75);
    expect(glass / hinted).toBeLessThan(0.95);
  });
});

describe("materials", () => {
  it("never give back more light than they get", () => {
    const bsdf = createBsdf();
    const rnd = random(5);
    for (const metal of [0, 0.5, 1])
      for (const rough of [0.05, 0.2, 0.5, 0.8, 1])
        for (const cos of [0.05, 0.3, 0.7, 1]) {
          bsdf.setup(0, 1, 0, Math.sqrt(1 - cos * cos), cos, 0, 1, 1, 1, metal, rough);
          let sum = 0;
          const n = 20000;
          for (let i = 0; i < n; i++) {
            if (!bsdf.sample((i + rnd()) / n, rnd(), rnd())) continue;
            const o = bsdf.out;
            sum += (o[0]! + o[3]!) / o[6]!;
          }
          const label = `metal ${metal} rough ${rough} cos ${cos}`;
          expect(sum / n, label).toBeLessThan(1.02);
          // Half a metal does not exist; it only has to stay close.
          expect(sum / n, label).toBeGreaterThan(metal === 0.5 ? 0.85 : 0.97);
        }
  });
});
