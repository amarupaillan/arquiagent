import { describe, expect, it } from "vitest";
import type { Material } from "../../src/scene.ts";
import { DEFAULT_LOOKS, MATERIALS } from "../../src/materials.ts";
import { drawPattern, type PatternImage } from "../../src/patterns.ts";

const all = Object.values(MATERIALS);
const textured = all.filter((m) => m.texture);

const lum = (img: PatternImage, x: number, y: number): number => {
  const o = (y * img.width + x) * 4;
  return img.color[o]! + img.color[o + 1]! + img.color[o + 2]!;
};
/** Mean change between a column and the next one (or a row and the next). */
function steps(img: PatternImage, axis: "x" | "y"): number[] {
  const [n, m] = axis === "x" ? [img.width, img.height] : [img.height, img.width];
  return Array.from({ length: n }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < m; k += 1) {
      const j = (i + 1) % n;
      sum += Math.abs(
        axis === "x" ? lum(img, i, k) - lum(img, j, k) : lum(img, k, i) - lum(img, k, j),
      );
    }
    return sum / m;
  });
}

describe("catalogue", () => {
  it("has valid keys and about two dozen finishes", () => {
    expect(all.length).toBeGreaterThanOrEqual(24);
    for (const [key, m] of Object.entries(MATERIALS)) {
      expect(m.key).toBe(key);
      expect(m.licence).toBe("own");
      for (const c of m.color) expect(c >= 0 && c <= 0.93).toBe(true);
    }
    expect(new Set(all.map((m) => m.name)).size).toBe(all.length);
  });

  it("gives every default look an existing material", () => {
    for (const key of Object.values(DEFAULT_LOOKS)) expect(MATERIALS[key]).toBeDefined();
    expect(Object.keys(DEFAULT_LOOKS).sort()).toEqual(
      (
        "wall floor ceiling soffit steel steel_dark glass door window_frame column duct counter " +
        "rubber burner white_appliance unknown service_water_cold service_water_hot service_drain " +
        "service_gas service_power service_exhaust"
      )
        .split(" ")
        .sort(),
    );
  });

  it("repeats a whole number of tiles, in pairs when they are staggered", () => {
    for (const m of textured) {
      const { tile_mm, params = {} } = m.texture!;
      if (params.tile_w) expect(tile_mm.w % Number(params.tile_w)).toBe(0);
      if (params.tile_h) expect(tile_mm.h % Number(params.tile_h)).toBe(0);
      if (params.bond) expect((tile_mm.h / Number(params.tile_h)) % 2).toBe(0);
    }
  });
});

describe("drawPattern", () => {
  it.each(textured.map((m) => [m.key, m] as const))("%s is seamless", (_, m) => {
    const img = drawPattern(m, 256);
    for (const axis of ["x", "y"] as const) {
      const all = steps(img, axis);
      const seam = all.pop()!;
      expect(seam).toBeLessThanOrEqual(Math.max(...all) * 1.15 + 0.5);
    }
  });

  it.each(textured.map((m) => [m.key, m] as const))("%s averages its own colour", (_, m) => {
    const img = drawPattern(m, 256);
    const mean = [0, 0, 0];
    img.color.forEach((v, i) => {
      if (i % 4 < 3) mean[i % 4]! += v / 255 / (img.width * img.height);
    });
    m.color.forEach((c, i) => expect(Math.abs(mean[i]! - c)).toBeLessThan(0.05));
  });

  it("is deterministic and packs its maps", () => {
    const m = MATERIALS.acero_inoxidable!;
    const a = drawPattern(m, 64);
    expect(drawPattern(m, 64)).toEqual(a);
    expect(a.color).toHaveLength(a.width * a.height * 4);
    expect(a.roughness![2]).toBe(255); // metalness
    expect(a.normal![2]).toBeGreaterThan(200);
  });

  it("puts the joints of a 30 x 60 tile every 300 and 600 mm", () => {
    const img = drawPattern(MATERIALS.ceramica_blanca_30x60!, 1200); // 1 px = 1 mm
    const dark = (get: (i: number) => number) =>
      Array.from({ length: 1200 }, (_, i) => i).filter((i) => get(i) < 620);
    const joints = (list: number[]) => [
      ...new Set(list.map((i) => Math.round((i + 0.5) / 100) * 100)),
    ];
    expect(joints(dark((x) => lum(img, x, 300)))).toEqual([0, 300, 600, 900, 1200]);
    expect(joints(dark((y) => lum(img, 150, y)))).toEqual([0, 600, 1200]);
  });

  it("keeps the proportion of the repeat and survives odd sizes", () => {
    const oak = drawPattern(MATERIALS.roble!, 200);
    expect([oak.width, oak.height]).toEqual([100, 200]);
    expect(drawPattern(MATERIALS.roble!, NaN).height).toBe(4);
    expect(drawPattern(MATERIALS.vidrio!, 512).width).toBe(4);
  });

  it("names a pattern it does not know", () => {
    const odd: Material = {
      ...MATERIALS.roble!,
      texture: { tile_mm: { w: 1, h: 1 }, pattern: "constructor" },
    };
    expect(() => drawPattern(odd, 8)).toThrow(/constructor/);
  });
});
