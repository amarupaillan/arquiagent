import type { RenderMaterial, RenderScene, RenderTexture, Rgb, Xyz } from "./types.ts";

/** Smooth noise that repeats, 0..1. */
function noise(period: number, seed: number): (x: number, y: number) => number {
  const at = (x: number, y: number): number => {
    const i = (((y % period) + period) % period) * period + (((x % period) + period) % period);
    let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  };
  const ease = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = ease(x - xi);
    const v = ease(y - yi);
    const top = at(xi, yi) * (1 - u) + at(xi + 1, yi) * u;
    return top * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
}

interface TileLook {
  readonly size: number;
  readonly columns: number;
  readonly rows: number;
  /** Shift of every other row, in tiles. */
  readonly bond: number;
  /** In fractions of the picture. */
  readonly joint: number;
  readonly tile: Rgb;
  readonly grout: Rgb;
  /** How different one tile is from the next. */
  readonly vary: number;
  readonly cloud: number;
  /** How far tiles lean: it breaks up reflections like a real wall. */
  readonly lean: number;
  readonly gloss: number;
  readonly dull: number;
}

function tiles(look: TileLook): RenderTexture {
  const { size, columns, rows, joint } = look;
  const rgba = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size);
  const normal = new Uint8Array(size * size * 3);
  const pick = noise(64, 3);
  const soft = noise(8, 5);
  const fine = noise(64, 9);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const row = Math.floor((y / size) * rows);
      const fx = (x / size) * columns + (row % 2) * look.bond;
      const col = Math.floor(fx) % columns;
      // Distance to the nearest joint, sideways and up.
      const across = Math.min(fx % 1, 1 - (fx % 1)) / columns;
      const fy = ((y / size) * rows) % 1;
      const up = Math.min(fy, 1 - fy) / rows;
      const edge = Math.min(across, up) - joint / 2;
      const px = 1 / size;
      const body = Math.min(1, Math.max(0, edge / px + 0.5));
      const id = pick(col * 7 + 1, row * 5 + 2);
      const clouds =
        soft((x / size) * 8, (y / size) * 8) * 0.6 + fine((x / size) * 64, (y / size) * 64) * 0.4;
      const shade = 1 + (id - 0.5) * look.vary + (clouds - 0.5) * look.cloud;
      const i = y * size + x;
      for (let k = 0; k < 3; k++)
        rgba[i * 4 + k] = Math.min(
          255,
          255 * (look.tile[k]! * shade * body + look.grout[k]! * (1 - body)),
        );
      rgba[i * 4 + 3] = 255;
      roughness[i] = 255 * ((look.gloss + (clouds - 0.5) * 0.06) * body + look.dull * (1 - body));
      // Rounded edge over 1.5 joints, plus the lean of the tile.
      const round = Math.max(0, 1 - Math.max(0, edge) / (joint * 0.75)) * body;
      const sideways = across < up;
      const sx = fx % 1 < 0.5 ? -1 : 1;
      const sy = fy < 0.5 ? 1 : -1;
      const nx =
        (pick(col * 3 + 9, row + 30) - 0.5) * look.lean + (sideways ? sx * round * 0.5 : 0);
      const ny =
        (pick(col + 40, row * 3 + 7) - 0.5) * look.lean + (sideways ? 0 : sy * round * 0.5);
      const l = Math.hypot(nx, ny, 1);
      normal[i * 3] = 127.5 * (nx / l + 1);
      normal[i * 3 + 1] = 127.5 * (ny / l + 1);
      normal[i * 3 + 2] = 127.5 * (1 / l + 1);
    }
  return { width: size, height: size, rgba, roughness, normal };
}

/** Fine lines along u. */
function brushed(size: number): RenderTexture {
  const rgba = new Uint8Array(size * size * 4).fill(255);
  const roughness = new Uint8Array(size * size);
  const lines = noise(size, 11);
  const wide = noise(16, 13);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const line = lines(x * 0.0625, y);
      const v = 0.93 + line * 0.07;
      for (let k = 0; k < 3; k++) rgba[i * 4 + k] = 255 * v;
      roughness[i] = 255 * (0.72 + line * 0.18 + wide((x / size) * 16, (y / size) * 16) * 0.1);
    }
  return { width: size, height: size, rgba, roughness };
}

class Builder {
  readonly materials: RenderMaterial[] = [];
  private readonly names: string[] = [];
  private readonly scale: number[] = [];
  private readonly positions: number[] = [];
  private readonly uvs: number[] = [];
  private readonly material: number[] = [];

  /** `metres` is the real size of one repeat of the texture. */
  define(name: string, material: RenderMaterial, metres = 1): void {
    this.names.push(name);
    this.scale.push(metres);
    this.materials.push(material);
  }

  /** Flat polygon with corners in order. The texture lies on it in real size. */
  face(name: string, points: readonly Xyz[]): void {
    const m = this.names.indexOf(name);
    if (m < 0) throw new RangeError(`unknown material ${name}`);
    const [a, b, c] = points as [Xyz, Xyz, Xyz];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [
      Math.abs(e[1] * f[2] - e[2] * f[1]),
      Math.abs(e[2] * f[0] - e[0] * f[2]),
      Math.abs(e[0] * f[1] - e[1] * f[0]),
    ] as const;
    const s = this.scale[m]!;
    const uv = (p: Xyz): readonly [number, number] =>
      n[1] >= n[0] && n[1] >= n[2]
        ? [p[0] / s, p[2] / s]
        : n[0] > n[2]
          ? [p[2] / s, -p[1] / s]
          : [p[0] / s, -p[1] / s];
    for (let i = 1; i + 1 < points.length; i++) {
      for (const p of [a, points[i]!, points[i + 1]!]) {
        this.positions.push(...p);
        this.uvs.push(...uv(p));
      }
      this.material.push(m);
    }
  }

  /** Box with its edges worked `r` metres: sharp edges are what makes a render look like one. */
  box(name: string, lo: Xyz, hi: Xyz, r = 0.002): void {
    const p = (sx: number, sy: number, sz: number, ix: number, iy: number, iz: number): Xyz => [
      sx < 0 ? lo[0] + r * ix : hi[0] - r * ix,
      sy < 0 ? lo[1] + r * iy : hi[1] - r * iy,
      sz < 0 ? lo[2] + r * iz : hi[2] - r * iz,
    ];
    for (const s of [-1, 1]) {
      this.face(name, [p(s, -1, -1, 0, 1, 1), p(s, 1, -1, 0, 1, 1), p(s, 1, 1, 0, 1, 1), p(s, -1, 1, 0, 1, 1)]); // prettier-ignore
      this.face(name, [p(-1, s, -1, 1, 0, 1), p(1, s, -1, 1, 0, 1), p(1, s, 1, 1, 0, 1), p(-1, s, 1, 1, 0, 1)]); // prettier-ignore
      this.face(name, [p(-1, -1, s, 1, 1, 0), p(1, -1, s, 1, 1, 0), p(1, 1, s, 1, 1, 0), p(-1, 1, s, 1, 1, 0)]); // prettier-ignore
    }
    if (r <= 0) return;
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        this.face(name, [p(s, t, -1, 0, 1, 1), p(s, t, 1, 0, 1, 1), p(s, t, 1, 1, 0, 1), p(s, t, -1, 1, 0, 1)]); // prettier-ignore
        this.face(name, [p(s, -1, t, 0, 1, 1), p(s, 1, t, 0, 1, 1), p(s, 1, t, 1, 1, 0), p(s, -1, t, 1, 1, 0)]); // prettier-ignore
        this.face(name, [p(-1, s, t, 1, 0, 1), p(1, s, t, 1, 0, 1), p(1, s, t, 1, 1, 0), p(-1, s, t, 1, 1, 0)]); // prettier-ignore
        for (const q of [-1, 1])
          this.face(name, [p(s, t, q, 0, 1, 1), p(s, t, q, 1, 0, 1), p(s, t, q, 1, 1, 0)]);
      }
  }

  /** Outline turned around a vertical axis: [radius, height] from bottom to top. */
  turned(
    name: string,
    x: number,
    y: number,
    z: number,
    outline: readonly (readonly [number, number])[],
    sides = 72,
  ): void {
    for (let i = 0; i < sides; i++) {
      const at = (k: number, [r, h]: readonly [number, number]): Xyz => {
        const a = (k / sides) * 2 * Math.PI;
        return [x + r * Math.cos(a), y + h, z + r * Math.sin(a)];
      };
      for (let j = 0; j + 1 < outline.length; j++) {
        const p = outline[j]!;
        const q = outline[j + 1]!;
        if (p[0] === 0) this.face(name, [at(0, p), at(i, q), at(i + 1, q)]);
        else if (q[0] === 0) this.face(name, [at(i, p), at(i + 1, p), at(0, q)]);
        else this.face(name, [at(i, p), at(i + 1, p), at(i + 1, q), at(i, q)]);
      }
    }
  }

  /** Round bar along x or z. */
  bar(name: string, from: Xyz, length: number, radius: number, axis: "x" | "z", sides = 20): void {
    const at = (k: number, along: number, r = radius): Xyz => {
      const a = (k / sides) * 2 * Math.PI;
      const [c, s] = [r * Math.cos(a), r * Math.sin(a)];
      return axis === "x"
        ? [from[0] + along, from[1] + c, from[2] + s]
        : [from[0] + c, from[1] + s, from[2] + along];
    };
    for (let i = 0; i < sides; i++) {
      this.face(name, [at(i, 0), at(i + 1, 0), at(i + 1, length), at(i, length)]);
      this.face(name, [at(0, 0, 0), at(i, 0), at(i + 1, 0)]);
      this.face(name, [at(0, length, 0), at(i, length), at(i + 1, length)]);
    }
  }

  triangles(): RenderScene["triangles"] {
    return {
      positions: new Float32Array(this.positions),
      uvs: new Float32Array(this.uvs),
      material: new Uint32Array(this.material),
    };
  }
}

const POT = (r: number, h: number): readonly (readonly [number, number])[] => [
  [0, 0], [r - 0.006, 0], [r, 0.006], [r, h], [r + 0.004, h + 0.003], [r - 0.003, h + 0.003],
  [r - 0.003, 0.006], [0, 0.006],
]; // prettier-ignore
const LID = (r: number): readonly (readonly [number, number])[] => [
  [r + 0.004, 0], [r + 0.004, 0.004], [r * 0.9, 0.014], [r * 0.5, 0.024], [0.012, 0.028],
  [0.012, 0.045], [0.022, 0.05], [0.022, 0.058], [0, 0.06],
]; // prettier-ignore
const BOWL: readonly (readonly [number, number])[] = [
  [0, 0], [0.035, 0], [0.04, 0.008], [0.07, 0.03], [0.085, 0.065], [0.082, 0.066], [0.066, 0.034],
  [0.03, 0.012], [0, 0.01],
]; // prettier-ignore

/** A small professional kitchen, 4 x 3 x 2.6 m, drawn by code: it needs no file and no licence. */
export function demoScene(): RenderScene {
  const b = new Builder();
  const plain = (color: Rgb, roughness: number, metalness = 0): RenderMaterial => ({
    color,
    roughness,
    metalness,
  });
  b.define("paint", plain([0.9, 0.89, 0.865], 1));
  b.define("ceiling", plain([0.93, 0.93, 0.92], 1));
  b.define(
    "tile",
    {
      ...plain([1, 1, 1], 1),
      texture: tiles({
        size: 1024, columns: 4, rows: 8, bond: 0.5, joint: 0.003,
        tile: [0.915, 0.915, 0.895], grout: [0.66, 0.65, 0.63],
        vary: 0.035, cloud: 0.015, lean: 0.018, gloss: 0.17, dull: 0.9,
      }),
    },
    0.8,
  ); // prettier-ignore
  b.define(
    "porcelain",
    {
      ...plain([1, 1, 1], 1),
      texture: tiles({
        size: 1024, columns: 2, rows: 2, bond: 0, joint: 0.0028,
        tile: [0.6, 0.585, 0.56], grout: [0.4, 0.39, 0.375],
        vary: 0.05, cloud: 0.12, lean: 0.004, gloss: 0.36, dull: 0.95,
      }),
    },
    1.2,
  ); // prettier-ignore
  b.define("steel", { ...plain([0.8, 0.8, 0.79], 0.36, 1), texture: brushed(256) }, 0.5);
  b.define("polished", plain([0.82, 0.82, 0.81], 0.14, 1));
  b.define("iron", plain([0.09, 0.09, 0.095], 0.5));
  b.define("knob", plain([0.05, 0.05, 0.055], 0.3));
  b.define("oven glass", plain([0.03, 0.03, 0.035], 0.06));
  b.define("frame", plain([0.87, 0.87, 0.86], 0.35));
  b.define("glass", { ...plain([0.95, 0.98, 0.97], 0), opacity: 0.03 });
  b.define("china", plain([0.93, 0.92, 0.89], 0.12));
  b.define("wood", plain([0.66, 0.46, 0.29], 0.5));
  b.define("copper", plain([0.93, 0.6, 0.45], 0.2, 1));
  b.define("green", plain([0.3, 0.46, 0.2], 0.6));
  b.define("lemon", plain([0.95, 0.78, 0.15], 0.45));
  b.define("cloth", plain([0.32, 0.42, 0.5], 1));
  b.define("outside", plain([0.62, 0.68, 0.5], 1));

  // Room.
  const [W, H, D] = [4, 2.6, 3];
  b.face("porcelain", [[0, 0, 0], [W, 0, 0], [W, 0, D], [0, 0, D]]); // prettier-ignore
  b.face("ceiling", [[0, H, 0], [W, H, 0], [W, H, D], [0, H, D]]); // prettier-ignore
  b.face("tile", [[0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0]]); // prettier-ignore
  b.face("paint", [[W, 0, 0], [W, 0, D], [W, H, D], [W, H, 0]]); // prettier-ignore
  b.face("paint", [[0, 0, D], [W, 0, D], [W, H, D], [0, H, D]]); // prettier-ignore
  // Left wall, 20 cm thick, around the window.
  const [z0, z1, y0, y1, T] = [1.0, 2.3, 1.02, 2.15, 0.2];
  const left = (za: number, zb: number, ya: number, yb: number): void =>
    b.face("paint", [[0, ya, za], [0, ya, zb], [0, yb, zb], [0, yb, za]]); // prettier-ignore
  left(0, z0, 0, H);
  left(z1, D, 0, H);
  left(z0, z1, 0, y0);
  left(z0, z1, y1, H);
  b.face("paint", [[0, y1, z0], [0, y1, z1], [-T, y1, z1], [-T, y1, z0]]); // prettier-ignore
  b.face("paint", [[0, y0, z0], [0, y1, z0], [-T, y1, z0], [-T, y0, z0]]); // prettier-ignore
  b.face("paint", [[0, y0, z1], [0, y1, z1], [-T, y1, z1], [-T, y0, z1]]); // prettier-ignore
  b.box("china", [-T, y0 - 0.03, z0], [0.03, y0, z1], 0.004);
  const [fx0, fx1, w] = [-0.16, -0.11, 0.045];
  b.box("frame", [fx0, y0, z0], [fx1, y0 + w, z1]);
  b.box("frame", [fx0, y1 - w, z0], [fx1, y1, z1]);
  for (const z of [z0, (z0 + z1 - w) / 2, z1 - w]) b.box("frame", [fx0, y0, z], [fx1, y1, z + w]);
  b.face("glass", [[-0.135, y0, z0], [-0.135, y0, z1], [-0.135, y1, z1], [-0.135, y1, z0]]); // prettier-ignore
  b.box("outside", [-7, -1, -8], [-6.8, 1.75, 12]);
  // Skirting.
  b.box("china", [0, 0, 0], [0.012, 0.1, D], 0.003);

  // Counters: top with a turned-down front, splashback, shelf below and legs.
  const counter = (x0: number, x1: number): void => {
    b.box("steel", [x0, 0.86, 0.01], [x1, 0.9, 0.7], 0.004);
    b.box("steel", [x0, 0.9, 0.01], [x1, 1.0, 0.03], 0.003);
    b.box("steel", [x0 + 0.03, 0.22, 0.04], [x1 - 0.03, 0.25, 0.66], 0.003);
    for (const x of [x0 + 0.03, x1 - 0.07])
      for (const z of [0.04, 0.62]) b.box("steel", [x, 0.0, z], [x + 0.04, 0.86, z + 0.04], 0.004);
  };
  counter(0.02, 1.48);
  counter(2.52, 3.22);

  // Range.
  const [r0, r1] = [1.5, 2.5];
  b.box("steel", [r0, 0.12, 0.02], [r1, 0.86, 0.72], 0.004);
  b.box("steel", [r0, 0.86, 0.02], [r1, 0.9, 0.76], 0.006);
  b.box("steel", [r0, 0.9, 0.02], [r1, 1.04, 0.05], 0.003);
  for (const x of [r0 + 0.04, r1 - 0.09]) b.box("iron", [x, 0, 0.6], [x + 0.05, 0.12, 0.65]);
  b.box("steel", [r0 + 0.02, 0.73, 0.72], [r1 - 0.02, 0.85, 0.745], 0.004);
  for (let i = 0; i < 6; i++) {
    const x = r0 + 0.12 + i * 0.152;
    b.bar("polished", [x, 0.79, 0.745], 0.006, 0.027, "z", 40);
    b.bar("knob", [x, 0.79, 0.75], 0.028, 0.021, "z", 40);
    b.box("china", [x - 0.0015, 0.795, 0.778], [x + 0.0015, 0.81, 0.7795], 0);
  }
  b.box("steel", [r0 + 0.04, 0.2, 0.72], [r1 - 0.04, 0.7, 0.75], 0.005);
  b.box("oven glass", [r0 + 0.2, 0.3, 0.749], [r1 - 0.2, 0.56, 0.753], 0.001);
  b.bar("polished", [r0 + 0.1, 0.645, 0.8], 0.8, 0.012, "x");
  for (const x of [r0 + 0.14, r1 - 0.16])
    b.box("polished", [x, 0.637, 0.75], [x + 0.02, 0.653, 0.8]);
  // Burners and grates.
  b.box("iron", [r0 + 0.03, 0.9, 0.08], [r1 - 0.03, 0.904, 0.7], 0.001);
  for (let i = 0; i < 3; i++) {
    const x = r0 + 0.04 + i * 0.31;
    for (const z of [0.09, 0.4]) {
      const at: Xyz = [x + 0.15, 0.904, z + 0.145];
      b.turned("iron", at[0], at[1], at[2], [[0.055, 0], [0.055, 0.012], [0.035, 0.016], [0.035, 0.022], [0, 0.024]], 40); // prettier-ignore
      for (const [a, c] of [
        [0, 0.012],
        [0.144, 0.156],
        [0.288, 0.3],
      ] as const)
        b.box("iron", [x + a, 0.925, z], [x + c, 0.94, z + 0.29], 0.002);
      for (const [a, c] of [
        [0, 0.012],
        [0.139, 0.151],
        [0.278, 0.29],
      ] as const)
        b.box("iron", [x, 0.925, z + a], [x + 0.3, 0.94, z + c], 0.002);
      for (const lx of [0, 0.288])
        for (const lz of [0, 0.278])
          b.box("iron", [x + lx, 0.904, z + lz], [x + lx + 0.012, 0.926, z + lz + 0.012], 0);
    }
  }

  // Hood: a slab, a sloped body, filters and the duct.
  const [h0, h1, hy, hz] = [1.35, 2.65, 1.92, 0.92];
  b.box("steel", [h0, hy, 0.01], [h1, hy + 0.09, hz], 0.004);
  const [t0, t1, ty, tz] = [1.6, 2.4, 2.36, 0.5];
  const low = hy + 0.09;
  const i = 0.008;
  b.face("steel", [[h0 + i, low, hz - i], [h1 - i, low, hz - i], [t1, ty, tz], [t0, ty, tz]]); // prettier-ignore
  b.face("steel", [[h0 + i, low, 0.01], [h0 + i, low, hz - i], [t0, ty, tz], [t0, ty, 0.01]]); // prettier-ignore
  b.face("steel", [[h1 - i, low, 0.01], [h1 - i, low, hz - i], [t1, ty, tz], [t1, ty, 0.01]]); // prettier-ignore
  b.box("steel", [t0, ty, 0.01], [t1, H, tz], 0.003);

  // Shelf over the left counter, with crockery.
  b.box("steel", [0.12, 1.5, 0.01], [1.22, 1.53, 0.31], 0.003);
  for (const x of [0.25, 1.07]) b.box("steel", [x, 1.38, 0.01], [x + 0.02, 1.5, 0.25], 0.002);
  for (let i = 0; i < 9; i++)
    b.turned("china", 0.32, 1.53 + i * 0.011, 0.16, [[0, 0], [0.07, 0], [0.115, 0.012], [0.117, 0.015], [0.07, 0.005], [0, 0.005]]); // prettier-ignore
  for (let i = 0; i < 4; i++) b.turned("china", 0.6, 1.53 + i * 0.022, 0.16, BOWL);
  b.turned("copper", 0.86, 1.53, 0.16, POT(0.085, 0.1));
  b.bar("copper", [0.86, 1.61, 0.245], 0.0, 0.006, "z");
  b.turned("polished", 1.08, 1.53, 0.16, POT(0.07, 0.15));

  // On the range and the counters.
  b.turned("polished", 1.69, 0.94, 0.235, POT(0.135, 0.2));
  b.turned("polished", 1.69, 1.143, 0.235, LID(0.135));
  for (const s of [-1, 1]) b.box("polished", [1.69 + s * 0.15 - 0.02, 1.08, 0.2], [1.69 + s * 0.15 + 0.02, 1.092, 0.27], 0.003); // prettier-ignore
  b.turned("copper", 2.31, 0.94, 0.545, POT(0.11, 0.085));
  b.bar("copper", [2.31, 1.01, 0.655], 0.19, 0.008, "z");
  b.box("wood", [0.55, 0.9, 0.25], [1.05, 0.93, 0.58], 0.006);
  b.turned("polished", 0.27, 0.9, 0.36, [[0, 0], [0.07, 0], [0.13, 0.05], [0.16, 0.11], [0.165, 0.112], [0.13, 0.045], [0.07, 0.004], [0, 0.004]]); // prettier-ignore
  const ball = (r: number): readonly (readonly [number, number])[] =>
    Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI;
      return [i === 0 || i === 12 ? 0 : r * Math.sin(a), r - r * Math.cos(a)] as const;
    });
  for (const [x, z] of [[0.23, 0.33], [0.31, 0.35], [0.26, 0.41]] as const) b.turned("lemon", x, 0.925, z, ball(0.034), 40); // prettier-ignore
  for (const [x, z] of [[0.68, 0.38], [0.76, 0.44], [0.85, 0.36]] as const) b.turned("green", x, 0.93, z, ball(0.032), 40); // prettier-ignore
  b.turned("china", 2.75, 0.9, 0.2, [[0, 0], [0.05, 0], [0.055, 0.01], [0.055, 0.13], [0.05, 0.13], [0.05, 0.01], [0, 0.01]]); // prettier-ignore
  for (const [x, z, y] of [[2.735, 0.19, 1.17], [2.76, 0.215, 1.2], [2.77, 0.18, 1.16]] as const) b.turned("wood", x, 0.92, z, [[0.006, 0], [0.006, y - 0.98], [0.02, y - 0.95], [0.018, y - 0.91], [0, y - 0.905]], 20); // prettier-ignore
  b.turned("polished", 0.4, 0.25, 0.35, POT(0.17, 0.26));
  b.turned("polished", 0.85, 0.25, 0.35, POT(0.14, 0.2));
  b.turned("polished", 0.85, 0.453, 0.35, LID(0.14));
  // Cloth over the oven rail.
  b.box("cloth", [1.72, 0.38, 0.813], [1.98, 0.66, 0.818], 0.002);
  b.box("cloth", [1.72, 0.657, 0.787], [1.98, 0.662, 0.818], 0.002);

  // Refrigerator.
  b.box("steel", [3.25, 0.1, 0.03], [3.97, 2.02, 0.72], 0.006);
  b.box("iron", [3.28, 0, 0.08], [3.94, 0.1, 0.68], 0);
  b.box("steel", [3.255, 0.12, 0.722], [3.965, 1.98, 0.77], 0.008);
  b.box("polished", [3.3, 0.85, 0.8], [3.325, 1.35, 0.82], 0.005);
  for (const y of [0.87, 1.31]) b.box("polished", [3.3, y, 0.77], [3.325, y + 0.02, 0.8], 0.002);

  // Ceiling panels with their trim.
  const panels: readonly Xyz[] = [[1.15, H - 0.012, 1.45], [2.85, H - 0.012, 1.45]]; // prettier-ignore
  const s = 0.3;
  for (const [x, , z] of panels) {
    const [a, c, g] = [s + 0.02, H - 0.02, 0.02];
    b.box("frame", [x - a, c, z - a], [x + a, H, z - a + g]);
    b.box("frame", [x - a, c, z + a - g], [x + a, H, z + a]);
    b.box("frame", [x - a, c, z - a], [x - a + g, H, z + a]);
    b.box("frame", [x + a - g, c, z - a], [x + a, H, z + a]);
  }

  return {
    triangles: b.triangles(),
    materials: b.materials,
    lights: panels.map((center) => ({
      center,
      u: [s * 2, 0, 0],
      v: [0, 0, s * 2],
      radiance: [10.4, 10, 9.3],
    })),
    sky: { zenith: [1.9, 2.6, 3.9], horizon: [4.6, 4.9, 5.2], ground: [2.4, 2.4, 2.2] },
    sun: { direction: [-0.75, 0.75, 0.42], irradiance: [13, 11.8, 9.8], radius_deg: 0.5 },
    portals: [{ center: [-T / 2, (y0 + y1) / 2, (z0 + z1) / 2], u: [0, 0, z1 - z0], v: [0, y1 - y0, 0] }], // prettier-ignore
    camera: { position: [3.42, 1.5, 2.88], target: [1.62, 1.2, 0], fov_deg: 50 },
  };
}
