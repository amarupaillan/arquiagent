import type { RenderMaterial, RenderScene, Xyz } from "../src/types.ts";

type Quad = readonly [Xyz, Xyz, Xyz, Xyz];

export function quads(list: readonly Quad[], material = 0): RenderScene["triangles"] {
  const out: number[] = [];
  for (const [a, b, c, d] of list) out.push(...a, ...b, ...c, ...a, ...c, ...d);
  return {
    positions: new Float32Array(out),
    material: new Uint32Array(list.length * 2).fill(material),
  };
}

export function boxQuads(lo: Xyz, hi: Xyz): Quad[] {
  const [x, y, z] = lo;
  const [X, Y, Z] = hi;
  return [
    [
      [x, y, z],
      [X, y, z],
      [X, y, Z],
      [x, y, Z],
    ],
    [
      [x, Y, z],
      [X, Y, z],
      [X, Y, Z],
      [x, Y, Z],
    ],
    [
      [x, y, z],
      [X, y, z],
      [X, Y, z],
      [x, Y, z],
    ],
    [
      [x, y, Z],
      [X, y, Z],
      [X, Y, Z],
      [x, Y, Z],
    ],
    [
      [x, y, z],
      [x, Y, z],
      [x, Y, Z],
      [x, y, Z],
    ],
    [
      [X, y, z],
      [X, Y, z],
      [X, Y, Z],
      [X, y, Z],
    ],
  ];
}

export const matte = (linear: number): RenderMaterial => {
  const s = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return { color: [s, s, s], metalness: 0, roughness: 1 };
};

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mean = (values: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]!;
  return sum / values.length;
};
