import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Material } from "../../src/scene.ts";
import { rgbOf } from "../../src/colours.ts";
import { DEFAULT_LOOKS, finishMaterial, lookMaterial, MATERIALS } from "../../src/materials.ts";
import {
  drawPattern,
  type Laying,
  patternAt,
  type PatternImage,
  tileRepeat,
} from "../../src/patterns.ts";

const all = Object.values(MATERIALS);
const textured = all.filter((m) => m.texture);

const drawn = new Map<Material, PatternImage>();
/** Each finish once, for all the tests that look at it. */
const small = (m: Material): PatternImage => {
  const image = drawn.get(m) ?? drawPattern(m, 256);
  drawn.set(m, image);
  return image;
};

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
      // What a bare metal gives back is measured, and copper gives back nearly all of the red.
      for (const c of m.color) expect(c >= 0 && c <= (m.metalness ? 1 : 0.93)).toBe(true);
    }
    expect(new Set(all.map((m) => m.name)).size).toBe(all.length);
  });

  it("gives every default look an existing material", () => {
    for (const [look, key] of Object.entries(DEFAULT_LOOKS)) {
      expect(lookMaterial(look).key).toBe(key);
    }
    expect(Object.keys(DEFAULT_LOOKS).sort()).toEqual(
      (
        "wall floor ceiling soffit steel steel_dark glass door window_frame column duct counter " +
        "rubber burner white_appliance lamp lamp_dark lamp_glow unknown service_water_cold " +
        "service_water_hot service_drain service_gas service_power service_exhaust"
      )
        .split(" ")
        .sort(),
    );
  });

  it("repeats a whole number of tiles", () => {
    for (const m of textured) {
      const { tile_mm, params = {} } = m.texture!;
      if (params.tile_w) expect(tile_mm.w % Number(params.tile_w)).toBe(0);
      if (Number(params.tile_h)) expect(tile_mm.h % Number(params.tile_h)).toBe(0);
    }
  });
});

describe("drawPattern", () => {
  it.each(textured.map((m) => [m.key, m] as const))("%s is seamless", (_, m) => {
    const img = small(m);
    for (const axis of ["x", "y"] as const) {
      const all = steps(img, axis);
      const seam = all.pop()!;
      expect(seam).toBeLessThanOrEqual(Math.max(...all) * 1.15 + 0.5);
    }
  });

  it.each(textured.map((m) => [m.key, m] as const))("%s averages its own colour", (_, m) => {
    const img = small(m);
    const mean = [0, 0, 0];
    img.color.forEach((v, i) => {
      if (i % 4 < 3) mean[i % 4]! += v / 255 / (img.width * img.height);
    });
    m.color.forEach((c, i) => expect(Math.abs(mean[i]! - c)).toBeLessThan(0.05));
  });

  it("is deterministic and packs its maps", () => {
    const m = MATERIALS["acero-inox-304"]!;
    const a = drawPattern(m, 64);
    expect(drawPattern(m, 64)).toEqual(a);
    expect(a.color).toHaveLength(a.width * a.height * 4);
    expect(a.roughness![2]).toBe(255); // metalness
    expect(a.normal![2]).toBeGreaterThan(200);
  });

  /** Where the joints fall along a line of pixels, mm, measured by their darkness. */
  function joints(img: PatternImage, axis: "x" | "y", across: number, mm: number): number[] {
    const n = axis === "x" ? img.width : img.height;
    // Several lines together, so that the clouds of the tile do not count.
    const lines = [-8, -4, 0, 4, 8].map((d) => across + d);
    const at = (i: number) =>
      lines.reduce((s, l) => s + (axis === "x" ? lum(img, i, l) : lum(img, l, i)), 0) / 5;
    const all = Array.from({ length: n }, (_, i) => at(i));
    const face = [...all].sort((a, b) => a - b)[Math.floor(n / 2)]!;
    const least = (face - Math.min(...all)) * 0.3;
    const found: number[] = [];
    let weight = 0;
    let sum = 0;
    // Starts half a tile in, so that the joint at 0 is not cut in two.
    const start = Math.round(n / 24);
    for (let k = 0; k <= n; k += 1) {
      const dark = face - at((k + start) % n);
      if (k < n && dark > least) {
        weight += dark;
        sum += dark * (k + start + 0.5);
      } else if (weight > 0) {
        found.push(((sum / weight) * mm) / n);
        [weight, sum] = [0, 0];
      }
    }
    return found;
  }

  it.each([
    ["porcelanato 20 x 20", { w: 200, h: 200 }, 6, 6],
    ["45 x 45", { w: 450, h: 450 }, 3, 3],
    ["22,5 x 90", { w: 225, h: 900 }, 6, 2],
    ["120 x 120", { w: 1200, h: 1200 }, 2, 2],
  ])("measures %s in the pixels", (_, tile, cols, rows) => {
    const m = finishMaterial({
      material: "porcelanato",
      color: "#c3c5c4",
      tile,
      joint: { mm: 2, color: "#222222" },
    })!;
    const { tile_mm } = m.texture!;
    expect(tile_mm).toEqual({ w: tile.w * cols, h: tile.h * rows });
    const img = drawPattern(m, 512);
    expect(Math.max(img.width, img.height)).toBe(512);
    for (const [axis, side, total, count] of [
      ["x", tile.w, tile_mm.w, cols],
      ["y", tile.h, tile_mm.h, rows],
    ] as const) {
      const other = axis === "x" ? img.height / rows : img.width / cols;
      const found = joints(img, axis, Math.round(other / 2), total);
      expect(found).toHaveLength(count);
      found.forEach((mm, i) => expect(Math.abs(mm - (i + 1) * side)).toBeLessThan(0.5));
    }
  });

  it("draws the colour that was chosen, with a joint that stands out from it", () => {
    for (const hex of ["#c3c5c4", "#1f2022", "#2f5a4a"]) {
      const at = patternAt(finishMaterial({ material: "porcelanato", color: hex })!);
      const face = at(300, 300);
      const joint = at(600, 300);
      rgbOf(hex).forEach((c, i) =>
        expect(Math.abs([face.r, face.g, face.b][i]! - c)).toBeLessThan(0.08),
      );
      expect(Math.abs(face.g - joint.g)).toBeGreaterThan(0.08);
      expect(joint.g > face.g).toBe(hex !== "#c3c5c4");
    }
  });

  it("keeps a thin joint in sight from far away", () => {
    const m = finishMaterial({ material: "ceramica", joint: { mm: 2, color: "#222222" } })!;
    expect(joints(drawPattern(m, 256), "x", 20, 1200)).toHaveLength(6);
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

describe("tiles of any size", () => {
  const side = fc.oneof(
    fc.integer({ min: 10, max: 3600 }),
    fc.integer({ min: 100, max: 36000 }).map((n) => n / 10),
  );
  const laying = fc.constantFrom<Laying>("grid", "brick", "herringbone");
  const share = fc.double({ min: 0, max: 1, noNaN: true });
  const paper = (tile: { w: number; h: number }, way: Laying, material = "porcelanato") =>
    finishMaterial({
      material,
      color: "#ffffff",
      tile,
      laying: way,
      joint: { mm: 2, color: "#000000" },
    })!;
  const isJoint = (s: { g: number }) => s.g < 0.4;

  it("closes without a seam", () => {
    fc.assert(
      fc.property(side, side, laying, share, share, (w, h, way, a, b) => {
        for (const material of ["porcelanato", "roble"]) {
          const m = paper({ w, h }, way, material);
          const { tile_mm } = m.texture!;
          const at = patternAt(m);
          const [x, y] = [a * tile_mm.w, b * tile_mm.h];
          const here = at(x, y);
          for (const next of [at(x + tile_mm.w, y), at(x, y + tile_mm.h)]) {
            // On the very edge of a joint, the last decimal may fall on the other side.
            if (isJoint(here) !== isJoint(next)) {
              const near = [-1e-6, 1e-6].flatMap((e) => [at(x + e, y), at(x, y + e)]);
              expect(near.some((s) => isJoint(s) === isJoint(next))).toBe(true);
            } else expect(next.g).toBeCloseTo(here.g, 4);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("has joints only every tile, and in the right share", () => {
    fc.assert(
      fc.property(side, side, laying, (w, h, way) => {
        const { tile_mm } = tileRepeat({ w, h }, way);
        const at = patternAt(paper({ w, h }, way));
        const n = 60;
        let dark = 0;
        // Fixed and without a rhythm of its own that could fall in step with the tiles.
        let seed = 1;
        const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        for (let i = 0; i < n * n; i += 1) {
          const [x, y] = [next() * tile_mm.w, next() * tile_mm.h];
          if (isJoint(at(x, y))) dark += 1;
        }
        const expected = 1 - ((w - 2) * (h - 2)) / (w * h);
        expect(Math.abs(dark / n ** 2 - expected)).toBeLessThan(0.035);
      }),
      { numRuns: 120 },
    );
  });

  it("gives every tile of a herringbone its whole size", () => {
    fc.assert(
      fc.property(side, side, share, share, (w, h, a, b) => {
        const [long, short] = [Math.max(w, h), Math.min(w, h)];
        const m = paper({ w, h }, "herringbone");
        const { tile_mm } = m.texture!;
        const at = patternAt(m);
        const [x, y] = [a * tile_mm.w, b * tile_mm.h];
        if (isJoint(at(x, y))) return;
        // Clear way along both diagonals until a joint: the two sides of the tile, less the joint.
        const way = (dx: number, dy: number): number => {
          const step = short / 40;
          let d = 0;
          while (d < long * 1.1 && !isJoint(at(x + dx * d, y + dy * d))) d += Math.min(step, 0.9);
          return d;
        };
        const k = Math.SQRT1_2;
        const sides = [way(k, k) + way(-k, -k), way(k, -k) + way(-k, k)].sort((p, q) => p - q);
        expect(Math.abs(sides[0]! - (short - 2))).toBeLessThan(2);
        expect(Math.abs(sides[1]! - (long - 2))).toBeLessThan(2);
      }),
      { numRuns: 40 },
    );
  });

  it("staggers by a half, or by a third when the tile is long", () => {
    const start = (tile: { w: number; h: number }, row: number): number => {
      const at = patternAt(paper(tile, "brick"));
      let x = 0;
      while (!isJoint(at(x, (row + 0.5) * tile.h)) || x < 2) x += 0.5;
      return x;
    };
    expect(Math.abs(start({ w: 200, h: 100 }, 1) - 99)).toBeLessThan(1);
    expect(Math.abs(start({ w: 600, h: 100 }, 1) - 399)).toBeLessThan(1);
    expect(Math.abs(start({ w: 600, h: 100 }, 2) - 199)).toBeLessThan(1);
  });

  it("fits in the texture of the viewer, up to a slab of 3 m", () => {
    for (const tile of [
      { w: 3000, h: 1200 },
      { w: 10, h: 3600 },
      { w: 50, h: 50 },
    ]) {
      for (const way of ["grid", "brick", "herringbone"] as const) {
        const img = drawPattern(paper(tile, way), 256);
        expect(Math.max(img.width, img.height)).toBe(256);
      }
    }
  });

  it("cuts every board from another place of the wood", () => {
    const at = patternAt(finishMaterial({ material: "roble", tile: { w: 150, h: 900 } })!);
    const board = (col: number) =>
      Array.from({ length: 40 }, (_, i) => at(col * 150 + 75, i * 20 + 5).g.toFixed(3)).join();
    expect(new Set([0, 1, 2, 3, 4].map(board)).size).toBe(5);
  });
});
