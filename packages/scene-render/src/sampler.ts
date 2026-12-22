/**
 * Scrambled Sobol pairs (Burley 2020). Every pixel, bounce and purpose gets its own shuffle of the
 * same well spread points, so the value depends only on (seed, pixel, sample, pair), never on which
 * worker asks.
 */
const reverse = (v: number): number => {
  let x = v;
  x = ((x >>> 1) & 0x55555555) | ((x & 0x55555555) << 1);
  x = ((x >>> 2) & 0x33333333) | ((x & 0x33333333) << 2);
  x = ((x >>> 4) & 0x0f0f0f0f) | ((x & 0x0f0f0f0f) << 4);
  x = ((x >>> 8) & 0x00ff00ff) | ((x & 0x00ff00ff) << 8);
  return (x >>> 16) | (x << 16);
};

const scramble = (v: number, seed: number): number => {
  let x = v;
  x ^= Math.imul(x, 0x3d20adea);
  x = (x + seed) | 0;
  x = Math.imul(x, (seed >>> 16) | 1);
  x ^= Math.imul(x, 0x05526c56);
  x ^= Math.imul(x, 0x53a22864);
  return x;
};

export const hash = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return h ^ (h >>> 15);
};

export interface Sampler {
  readonly start: (pixel: number, sample: number) => void;
  /** Fills `out` with the two numbers, 0 <= x < 1, of this pair. */
  readonly pair: (index: number) => void;
  readonly out: Float64Array;
}

export function createSampler(seed: number, spp: number): Sampler {
  const bits = Math.max(1, Math.ceil(Math.log2(spp)));
  const mask = 2 ** bits - 1;
  // Second Sobol dimension, already bit-reversed, for the indices in use.
  const second = new Int32Array(mask + 1);
  for (let i = 0; i <= mask; i++) {
    let r = 0;
    for (let v = 1 << 31, n = i; n !== 0; n >>>= 1, v ^= v >>> 1) if (n & 1) r ^= v;
    second[i] = reverse(r);
  }
  const out = new Float64Array(2);
  let base = 0;
  let turned = 0;
  return {
    out,
    start: (pixel, sample) => {
      base = hash(pixel, seed);
      turned = reverse(sample);
    },
    pair: (index) => {
      const s = hash(base, index);
      // Shuffling the low bits only depends on the bits below them: masking keeps a permutation.
      const i = reverse(scramble(turned, s)) & mask;
      out[0] = (reverse(scramble(i, hash(s, 1))) >>> 0) / 4294967296;
      out[1] = (reverse(scramble(second[i]!, hash(s, 2))) >>> 0) / 4294967296;
    },
  };
}
