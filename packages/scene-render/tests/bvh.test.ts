import { describe, expect, it } from "vitest";
import { buildBvh, createIntersector } from "../src/bvh.ts";
import { boxQuads, quads, random } from "./helpers.ts";

function brute(p: Float32Array, o: number[], d: number[]): number {
  let best = Infinity;
  for (let i = 0; i < p.length; i += 9) {
    const e1 = [p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!] as const;
    const e2 = [p[i + 6]! - p[i]!, p[i + 7]! - p[i + 1]!, p[i + 8]! - p[i + 2]!] as const;
    const [dx, dy, dz] = d as [number, number, number];
    const h = [dy * e2[2] - dz * e2[1], dz * e2[0] - dx * e2[2], dx * e2[1] - dy * e2[0]] as const;
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (det === 0) continue;
    const s = [o[0]! - p[i]!, o[1]! - p[i + 1]!, o[2]! - p[i + 2]!] as const;
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
    const q = [
      s[1] * e1[2] - s[2] * e1[1],
      s[2] * e1[0] - s[0] * e1[2],
      s[0] * e1[1] - s[1] * e1[0],
    ] as const;
    const v = (dx * q[0] + dy * q[1] + dz * q[2]) / det;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (u >= 0 && v >= 0 && u + v <= 1 && t > 0 && t < best) best = t;
  }
  return best;
}

describe("bvh", () => {
  it("finds the same hits as testing every triangle", () => {
    const rnd = random(7);
    const positions = new Float32Array(3000 * 9);
    for (let t = 0; t < 3000; t++) {
      const c = [rnd() * 10, rnd() * 10, rnd() * 10];
      for (let k = 0; k < 9; k++) positions[t * 9 + k] = c[k % 3]! + (rnd() - 0.5) * 0.8;
    }
    const ix = createIntersector(buildBvh(positions));
    let hits = 0;
    for (let i = 0; i < 3000; i++) {
      const o = [rnd() * 14 - 2, rnd() * 14 - 2, rnd() * 14 - 2];
      const d = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const want = brute(positions, o, d);
      const id = ix.closest(o[0]!, o[1]!, o[2]!, d[0]!, d[1]!, d[2]!, Infinity);
      if (want === Infinity) expect(id).toBe(-1);
      else {
        hits++;
        expect(ix.hit[0]).toBeCloseTo(want, 9);
      }
    }
    expect(hits).toBeGreaterThan(500);
  });

  it("has no cracks: nothing escapes a closed box, not even along edges and axes", () => {
    const ix = createIntersector(buildBvh(quads(boxQuads([0, 0, 0], [4, 2.6, 3])).positions));
    const rnd = random(3);
    for (let i = 0; i < 20000; i++) {
      // Every third ray aims at the diagonal or the edges, where two triangles meet.
      const k = i % 3 === 0 ? rnd() : -1;
      const tx = k >= 0 ? k * 4 : rnd() * 4;
      const ty = k >= 0 && i % 2 === 0 ? k * 2.6 : k >= 0 ? 0 : rnd() * 2.6;
      expect(ix.closest(2, 1.3, 1.5, tx - 2, ty - 1.3, -1.5, Infinity)).toBeGreaterThanOrEqual(0);
    }
    for (const d of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [-1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ] as const)
      expect(ix.closest(2, 1.3, 1.5, d[0], d[1], d[2], Infinity)).toBeGreaterThanOrEqual(0);
  });

  it("copes with no triangles and with many identical ones", () => {
    expect(
      createIntersector(buildBvh(new Float32Array(0))).closest(0, 0, 0, 0, 0, 1, Infinity),
    ).toBe(-1);
    const one = [0, 0, 1, 1, 0, 1, 0, 1, 1];
    const same = new Float32Array(Array.from({ length: 500 }, () => one).flat());
    const ix = createIntersector(buildBvh(same));
    expect(ix.closest(0.2, 0.2, 0, 0, 0, 1, Infinity)).toBeGreaterThanOrEqual(0);
    expect(ix.hit[0]).toBeCloseTo(1, 9);
  });
});
