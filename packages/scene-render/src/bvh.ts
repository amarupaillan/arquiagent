/**
 * Bounding volume tree in flat arrays over shared memory: built once, read by every worker.
 * Each inner node holds the boxes of its two children, so a step reads one stretch of memory.
 */
export interface Bvh {
  /** 12 numbers per inner node: min and max of the left child, then of the right child. */
  readonly boxes: Float32Array;
  /** 2 per inner node. >= 0 is an inner node; negative is a leaf, -(first * 8 + count) - 1. */
  readonly children: Int32Array;
  readonly root: number;
  /** 9 numbers per triangle, in leaf order: corner, edge 1, edge 2. */
  readonly tris: Float64Array;
  /** Leaf order -> index of the caller. */
  readonly order: Uint32Array;
}

const BINS = 16;
const MAX_LEAF = 4;
/** Deeper than this the split is by count, which bounds the traversal stack. */
const DEEP = 48;
const STACK = 128;

export const shared = {
  f32: (n: number) => new Float32Array(new SharedArrayBuffer(n * 4)),
  f64: (n: number) => new Float64Array(new SharedArrayBuffer(n * 8)),
  i32: (n: number) => new Int32Array(new SharedArrayBuffer(n * 4)),
  u32: (n: number) => new Uint32Array(new SharedArrayBuffer(n * 4)),
  u8: (from: ArrayLike<number>) => {
    const out = new Uint8Array(new SharedArrayBuffer(from.length));
    out.set(from);
    return out;
  },
};

const halfArea = (b: Float64Array, o: number): number => {
  const x = b[o + 3]! - b[o]!;
  const y = b[o + 4]! - b[o + 1]!;
  const z = b[o + 5]! - b[o + 2]!;
  return x < 0 ? 0 : x * y + y * z + z * x;
};

const clear = (b: Float64Array, o: number): void => {
  b[o] = b[o + 1] = b[o + 2] = Infinity;
  b[o + 3] = b[o + 4] = b[o + 5] = -Infinity;
};

const grow = (b: Float64Array, o: number, a: Float64Array | Float32Array, p: number): void => {
  for (let k = 0; k < 3; k++) {
    if (a[p + k]! < b[o + k]!) b[o + k] = a[p + k]!;
    if (a[p + 3 + k]! > b[o + 3 + k]!) b[o + 3 + k] = a[p + 3 + k]!;
  }
};

export function buildBvh(positions: Float32Array): Bvh {
  const n = positions.length / 9;
  const order = shared.u32(n);
  const bounds = new Float32Array(n * 6);
  const centres = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    order[t] = t;
    for (let k = 0; k < 3; k++) {
      const a = positions[t * 9 + k]!;
      const b = positions[t * 9 + 3 + k]!;
      const c = positions[t * 9 + 6 + k]!;
      const lo = Math.min(a, b, c);
      const hi = Math.max(a, b, c);
      bounds[t * 6 + k] = lo;
      bounds[t * 6 + 3 + k] = hi;
      centres[t * 3 + k] = (lo + hi) / 2;
    }
  }

  const boxes = new Float32Array(Math.max(1, n) * 12);
  const children = new Int32Array(Math.max(1, n) * 2);
  let nodes = 0;
  const binBox = new Float64Array(BINS * 6);
  const binCount = new Int32Array(BINS);
  const rightCost = new Float64Array(BINS);
  const run = new Float64Array(6);
  const mid = new Float64Array(6);

  /** Position of the first triangle of the right half, or -1 to stay a leaf. */
  const split = (from: number, to: number, depth: number): number => {
    const count = to - from;
    if (count <= 1) return -1;
    clear(mid, 0);
    clear(run, 0);
    for (let i = from; i < to; i++) {
      const t = order[i]!;
      grow(run, 0, bounds, t * 6);
      for (let k = 0; k < 3; k++) {
        const c = centres[t * 3 + k]!;
        if (c < mid[k]!) mid[k] = c;
        if (c > mid[k + 3]!) mid[k + 3] = c;
      }
    }
    const whole = halfArea(run, 0);
    let best = Infinity;
    let axis = 0;
    let cut = 0;
    if (depth < DEEP)
      for (let k = 0; k < 3; k++) {
        const lo = mid[k]!;
        const size = mid[k + 3]! - lo;
        if (!(size > 0)) continue;
        const scale = BINS / size;
        binCount.fill(0);
        for (let b = 0; b < BINS; b++) clear(binBox, b * 6);
        for (let i = from; i < to; i++) {
          const t = order[i]!;
          const b = Math.min(BINS - 1, Math.floor((centres[t * 3 + k]! - lo) * scale));
          binCount[b]!++;
          grow(binBox, b * 6, bounds, t * 6);
        }
        clear(run, 0);
        let c = 0;
        for (let b = BINS - 1; b > 0; b--) {
          grow(run, 0, binBox, b * 6);
          c += binCount[b]!;
          rightCost[b] = c * halfArea(run, 0);
        }
        clear(run, 0);
        c = 0;
        for (let b = 0; b < BINS - 1; b++) {
          grow(run, 0, binBox, b * 6);
          c += binCount[b]!;
          if (c === 0 || c === count) continue;
          const cost = c * halfArea(run, 0) + rightCost[b + 1]!;
          if (cost < best) {
            best = cost;
            axis = k;
            cut = b;
          }
        }
      }
    if (best < Infinity) {
      if (count <= MAX_LEAF && best + whole >= count * whole) return -1;
      const lo = mid[axis]!;
      const scale = BINS / (mid[axis + 3]! - lo);
      let i = from;
      let j = to - 1;
      while (i <= j) {
        const t = order[i]!;
        if (Math.min(BINS - 1, Math.floor((centres[t * 3 + axis]! - lo) * scale)) <= cut) i++;
        else {
          order[i] = order[j]!;
          order[j--] = t;
        }
      }
      return i;
    }
    return count <= MAX_LEAF ? -1 : from + (count >> 1);
  };

  const box = new Float64Array(6);
  const build = (from: number, to: number, depth: number): number => {
    const at = split(from, to, depth);
    if (at < 0) return -(from * 8 + (to - from)) - 1;
    const node = nodes++;
    for (let side = 0; side < 2; side++) {
      const a = side === 0 ? from : at;
      const b = side === 0 ? at : to;
      clear(box, 0);
      for (let i = a; i < b; i++) grow(box, 0, bounds, order[i]! * 6);
      boxes.set(box, node * 12 + side * 6);
      children[node * 2 + side] = build(a, b, depth + 1);
    }
    return node;
  };
  const root = build(0, n, 0);

  const tris = shared.f64(n * 9);
  for (let i = 0; i < n; i++) {
    const p = order[i]! * 9;
    for (let k = 0; k < 3; k++) {
      const a = positions[p + k]!;
      tris[i * 9 + k] = a;
      tris[i * 9 + 3 + k] = positions[p + 3 + k]! - a;
      tris[i * 9 + 6 + k] = positions[p + 6 + k]! - a;
    }
  }
  const outBoxes = shared.f32(nodes * 12);
  outBoxes.set(boxes.subarray(0, nodes * 12));
  const outChildren = shared.i32(nodes * 2);
  outChildren.set(children.subarray(0, nodes * 2));
  return { boxes: outBoxes, children: outChildren, root, tris, order };
}

export interface Intersector {
  /** After a hit: distance (in lengths of the direction), and the two barycentric weights. */
  readonly hit: Float64Array;
  /** Leaf-order index of the nearest triangle, or -1. */
  readonly closest: (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    limit: number,
  ) => number;
  /**
   * How much light crosses from the origin up to `limit`: 0 behind something solid. `through` says
   * how much a sheet lets pass (index in leaf order, direction).
   */
  readonly passes: (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    limit: number,
  ) => number;
}

/** Neighbouring triangles overlap by this much, so no ray slips between them. */
const SEAM = 1e-6;

export function createIntersector(
  bvh: Bvh,
  through: (tri: number, dx: number, dy: number, dz: number) => number = () => 0,
): Intersector {
  const { boxes, children, root, tris } = bvh;
  const hit = new Float64Array(3);
  const stack = new Int32Array(STACK);
  const near = new Float64Array(STACK);

  const trace = (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    limit: number,
    any: boolean,
  ): number => {
    const ix = 1 / (dx === 0 ? 1e-30 : dx);
    const iy = 1 / (dy === 0 ? 1e-30 : dy);
    const iz = 1 / (dz === 0 ? 1e-30 : dz);
    let best = limit;
    let found = -1;
    let light = 1;
    let sp = 0;
    let ref = root;
    for (;;) {
      if (ref >= 0) {
        const o = ref * 12;
        let a = (boxes[o]! - ox) * ix;
        let b = (boxes[o + 3]! - ox) * ix;
        let lo0 = a < b ? a : b;
        let hi0 = a < b ? b : a;
        a = (boxes[o + 1]! - oy) * iy;
        b = (boxes[o + 4]! - oy) * iy;
        let n = a < b ? a : b;
        let f = a < b ? b : a;
        if (n > lo0) lo0 = n;
        if (f < hi0) hi0 = f;
        a = (boxes[o + 2]! - oz) * iz;
        b = (boxes[o + 5]! - oz) * iz;
        n = a < b ? a : b;
        f = a < b ? b : a;
        if (n > lo0) lo0 = n;
        if (f < hi0) hi0 = f;

        a = (boxes[o + 6]! - ox) * ix;
        b = (boxes[o + 9]! - ox) * ix;
        let lo1 = a < b ? a : b;
        let hi1 = a < b ? b : a;
        a = (boxes[o + 7]! - oy) * iy;
        b = (boxes[o + 10]! - oy) * iy;
        n = a < b ? a : b;
        f = a < b ? b : a;
        if (n > lo1) lo1 = n;
        if (f < hi1) hi1 = f;
        a = (boxes[o + 8]! - oz) * iz;
        b = (boxes[o + 11]! - oz) * iz;
        n = a < b ? a : b;
        f = a < b ? b : a;
        if (n > lo1) lo1 = n;
        if (f < hi1) hi1 = f;

        const h0 = hi0 >= 0 && lo0 <= hi0 * 1.0000001 + 1e-9 && lo0 < best;
        const h1 = hi1 >= 0 && lo1 <= hi1 * 1.0000001 + 1e-9 && lo1 < best;
        const c0 = children[ref * 2]!;
        const c1 = children[ref * 2 + 1]!;
        if (h0 && h1) {
          if (lo0 <= lo1) {
            stack[sp] = c1;
            near[sp++] = lo1;
            ref = c0;
          } else {
            stack[sp] = c0;
            near[sp++] = lo0;
            ref = c1;
          }
          continue;
        }
        if (h0) {
          ref = c0;
          continue;
        }
        if (h1) {
          ref = c1;
          continue;
        }
      } else {
        const leaf = -ref - 1;
        const first = leaf >> 3;
        const last = first + (leaf & 7);
        for (let i = first; i < last; i++) {
          const t = i * 9;
          const e1x = tris[t + 3]!;
          const e1y = tris[t + 4]!;
          const e1z = tris[t + 5]!;
          const e2x = tris[t + 6]!;
          const e2y = tris[t + 7]!;
          const e2z = tris[t + 8]!;
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det === 0) continue;
          const inv = 1 / det;
          const sx = ox - tris[t]!;
          const sy = oy - tris[t + 1]!;
          const sz = oz - tris[t + 2]!;
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (!(u >= -SEAM && u <= 1 + SEAM)) continue;
          const qx = sy * e1z - sz * e1y;
          const qy = sz * e1x - sx * e1z;
          const qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (!(v >= -SEAM && u + v <= 1 + SEAM)) continue;
          const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (!(d > 0 && d < best)) continue;
          if (any) {
            light *= through(i, dx, dy, dz);
            if (light === 0) return 0;
          } else {
            best = d;
            found = i;
            hit[0] = d;
            hit[1] = u;
            hit[2] = v;
          }
        }
      }
      do {
        if (sp === 0) return any ? light : found;
        sp--;
      } while (near[sp]! >= best);
      ref = stack[sp]!;
    }
  };

  return {
    hit,
    closest: (ox, oy, oz, dx, dy, dz, limit) => trace(ox, oy, oz, dx, dy, dz, limit, false),
    passes: (ox, oy, oz, dx, dy, dz, limit) => trace(ox, oy, oz, dx, dy, dz, limit, true),
  };
}
