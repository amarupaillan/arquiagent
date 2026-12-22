import type { Material } from "./scene.ts";

/**
 * Finishes drawn by code: pure, the same bytes for the same input, and seamless on both axes.
 *
 * Row 0 is the TOP of the drawing (canvas order). All the arrays are RGBA, ready for a canvas or
 * a GPU texture:
 *   color      sRGB. It is the finish, not a tint: do not multiply it by `material.color`.
 *   roughness  packed as glTF does: G roughness, B metalness, R 255. Factors must then be 1.
 *   normal     tangent space, OpenGL style (+x is +u, +y is +v). Relief in real millimetres.
 */
export interface PatternImage {
  readonly width: number;
  readonly height: number;
  readonly color: Uint8ClampedArray;
  readonly roughness?: Uint8ClampedArray;
  readonly normal?: Uint8ClampedArray;
}

type Rgb = readonly [number, number, number];

/** What a pattern says about one point. `tone` multiplies the colour; height in mm. */
interface Sample {
  r: number;
  g: number;
  b: number;
  rough: number;
  height: number;
}

interface Sheet {
  readonly w: number;
  readonly h: number;
  /** Size of one pixel, mm. */
  readonly px: number;
  readonly py: number;
  readonly base: Rgb;
  readonly rough: number;
  readonly num: (name: string, fallback: number) => number;
  readonly hex: (name: string, fallback: string) => Rgb;
  readonly text: (name: string, fallback: string) => string;
}

/** Called once per pixel with the point in mm from the top left corner. */
type Painter = (x: number, y: number, out: Sample) => void;

const MAX_PX = 4096;

/** `pxPerTile`: pixels on the longest side of one repeat (`texture.tile_mm`). */
export function drawPattern(material: Material, pxPerTile: number): PatternImage {
  const texture = material.texture;
  const base = material.color;
  if (!texture) {
    const color = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i += 1) {
      color.set([base[0] * 255, base[1] * 255, base[2] * 255, 255], i * 4);
    }
    return { width: 4, height: 4, color };
  }
  const { w, h } = texture.tile_mm;
  const size = Math.min(MAX_PX, Math.max(4, Math.round(pxPerTile) || 4));
  const width = Math.max(4, Math.round((size * w) / Math.max(w, h)));
  const height = Math.max(4, Math.round((size * h) / Math.max(w, h)));
  const params = texture.params ?? {};
  const make = Object.hasOwn(PAINTERS, texture.pattern) ? PAINTERS[texture.pattern] : undefined;
  if (!make) throw new Error(`Unknown pattern "${texture.pattern}" in ${material.key}`);
  const text = (name: string, fallback: string) => String(params[name] ?? fallback);
  const sheet: Sheet = {
    w,
    h,
    px: w / width,
    py: h / height,
    base,
    rough: material.roughness,
    num: (name, fallback) => Number(params[name] ?? fallback),
    hex: (name, fallback) => parseHex(text(name, fallback)),
    text,
  };
  const paint = make(sheet);

  const color = new Uint8ClampedArray(width * height * 4);
  const roughness = new Uint8ClampedArray(width * height * 4);
  const relief = new Float32Array(width * height);
  const s: Sample = { r: 0, g: 0, b: 0, rough: 0, height: 0 };
  for (let j = 0, i = 0; j < height; j += 1) {
    for (let k = 0; k < width; k += 1, i += 1) {
      s.r = base[0];
      s.g = base[1];
      s.b = base[2];
      s.rough = material.roughness;
      s.height = 0;
      paint((k + 0.5) * sheet.px, (j + 0.5) * sheet.py, s);
      const o = i * 4;
      color[o] = s.r * 255;
      color[o + 1] = s.g * 255;
      color[o + 2] = s.b * 255;
      color[o + 3] = 255;
      roughness[o] = 255;
      roughness[o + 1] = s.rough * 255;
      roughness[o + 2] = material.metalness * 255;
      roughness[o + 3] = 255;
      relief[i] = s.height;
    }
  }
  return { width, height, color, roughness, normal: normals(relief, width, height, sheet) };
}

function normals(relief: Float32Array, width: number, height: number, sheet: Sheet) {
  const out = new Uint8ClampedArray(width * height * 4);
  const read = (k: number, j: number) => relief[j * width + k] ?? 0;
  for (let j = 0; j < height; j += 1) {
    const up = (j + height - 1) % height;
    const down = (j + 1) % height;
    for (let k = 0; k < width; k += 1) {
      const dx = (read((k + 1) % width, j) - read((k + width - 1) % width, j)) / (2 * sheet.px);
      const dy = (read(k, up) - read(k, down)) / (2 * sheet.py);
      const l = Math.hypot(dx, dy, 1);
      const o = (j * width + k) * 4;
      out[o] = (0.5 - dx / l / 2) * 255;
      out[o + 1] = (0.5 - dy / l / 2) * 255;
      out[o + 2] = (0.5 + 1 / l / 2) * 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

const PAINTERS: Readonly<Record<string, (sheet: Sheet) => Painter>> = {
  tile: tilePainter,
  acoustic: acousticPainter,
  plaster: plasterPainter,
  concrete: concretePainter,
  brushed: brushedPainter,
  spangle: spanglePainter,
  wood: woodPainter,
  granite: granitePainter,
  terrazzo: terrazzoPainter,
  flake: flakePainter,
};

/** Tiles or panels with a joint. `tile_h: 0` leaves only the vertical joints. */
function tilePainter(sheet: Sheet): Painter {
  const { w, h, px, py, num } = sheet;
  const tw = num("tile_w", w);
  const th = num("tile_h", 0);
  const joint = num("joint", 3);
  const jointColor = sheet.hex("joint_color", "#999999");
  const vary = num("vary", 0);
  const bond = num("bond", 0);
  const edge = num("edge", 1.5);
  const mottle = num("mottle", 0);
  const speckle = num("speckle", 0);
  const cols = Math.round(w / tw);
  const rows = th ? Math.round(h / th) : 1;
  const cloud = fbm(w / 200, h / 200, 4, 11);
  const grain = noise(w / 2.5, h / 2.5, 17);
  return (x, y, out) => {
    const row = th ? Math.min(rows - 1, Math.floor(y / th)) : 0;
    const sx = x + (row % 2) * bond * tw;
    const col = Math.floor(sx / tw) % cols;
    const dx = toLine(sx, tw);
    const dy = th ? toLine(y, th) : Infinity;
    const id = col + row * cols;
    let tone = 1 + vary * (2 * hash(id, 3, 5) - 1);
    if (mottle) {
      // Each tile takes another piece of the cloud, as if cut from another slab.
      const jump = Math.floor(hash(id, 1, 7) * 8) / 8;
      tone += mottle * 2 * (cloud(x / w + jump, y / h + jump) - 0.5);
    }
    if (speckle) tone += speckle * 2 * (grain(x / w, y / h) - 0.5);
    const gap = Math.max(cover(dx, joint, px), cover(dy, joint, py));
    scale(out, tone);
    blend(out, jointColor, gap);
    out.rough = mix(out.rough, 0.9, gap);
    // The glaze falls towards the joint over `edge` mm.
    const inside = Math.min(dx, dy) - joint / 2;
    const t = clamp01(inside / edge);
    out.height = edge > 3 ? t * 1.4 : t * (2 - t) * 0.6;
  };
}

/** Suspended ceiling: mineral fibre boards on a white metal grid. */
function acousticPainter(sheet: Sheet): Painter {
  const { w, h, px, py, num } = sheet;
  const tw = num("tile_w", 600);
  const th = num("tile_h", 600);
  const bar = num("bar", 24);
  const barColor = sheet.hex("bar_color", "#eeeeee");
  const pits = cells(w / 11, h / 11, 23);
  const fine = noise(w / 3, h / 3, 29);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const dx = toLine(x, tw);
    const dy = toLine(y, th);
    const onBar = Math.max(cover(dx, bar, px), cover(dy, bar, py));
    // A thin shadow where the board rests on the bar.
    const shade = Math.max(cover(dx, bar + 6, px), cover(dy, bar + 6, py)) - onBar;
    pits(x / w, y / h, cell);
    const radius = 0.08 + 0.17 * hash(cell.id, 2, 31);
    const pit = (hash(cell.id, 5, 37) < 0.45 ? 1 : 0) * soft(radius, cell.d, px / 11);
    scale(out, (1 + 0.03 * (fine(x / w, y / h) - 0.5)) * (1 - 0.3 * pit) * (1 - 0.22 * shade));
    blend(out, barColor, onBar);
    out.rough = mix(out.rough, 0.45, onBar);
    out.height = onBar ? 1.5 * onBar : -0.8 * pit;
  };
}

/** Rolled paint, and with a small repeat, anything matt and slightly rough. */
function plasterPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const vary = num("vary", 0.012);
  const depth = num("depth", 0.08);
  const broad = fbm(w / 150, h / 150, 3, 41);
  const roller = fbm(w / 6, h / 6, 2, 43);
  return (x, y, out) => {
    const grain = roller(x / w, y / h) - 0.5;
    scale(out, 1 + vary * (2 * (broad(x / w, y / h) - 0.5) + grain));
    out.height = depth * grain;
  };
}

function concretePainter(sheet: Sheet): Painter {
  const { w, h, px } = sheet;
  const clouds = fbm(w / 500, h / 500, 5, 53);
  const trowel = fbm(w / 300, h / 200, 4, 59);
  const sand = noise(w / 3, h / 3, 61);
  const pores = cells(w / 45, h / 45, 67);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const cloud = clouds(u, v) - 0.5;
    const sweep = trowel(u, v) - 0.5;
    pores(u, v, cell);
    const radius = 0.015 + 0.035 * hash(cell.id, 3, 71);
    const pore = (hash(cell.id, 7, 73) < 0.35 ? 1 : 0) * soft(radius, cell.d, px / 45);
    scale(out, (1 + 0.27 * cloud + 0.05 * sweep + 0.05 * (sand(u, v) - 0.5)) * (1 - 0.35 * pore));
    out.rough += 0.25 * cloud;
    out.height = 0.05 * sweep - 0.6 * pore;
  };
}

/** Fine horizontal scratches, long along u. */
function brushedPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const amount = num("amount", 0.1);
  const long = noise(3, h / 1.2, 79);
  const medium = noise(7, h / 2.5, 83);
  const wide = noise(2, h / 18, 89);
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const line = 0.5 * long(u, v) + 0.35 * medium(u, v) + 0.15 * wide(u, v) - 0.5;
    scale(out, 1 + 2 * amount * line);
    out.rough += 0.25 * line;
    out.height = 0.01 * line;
  };
}

/** Zinc crystals: flat grains, each with its own shine. */
function spanglePainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const size = num("size", 14);
  const amount = num("amount", 0.12);
  const grains = cells(w / size, h / size, 97);
  const bend = noise(w / 9, h / 9, 101);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const warp = (bend(u, v) - 0.5) * 0.25;
    grains(u + (warp * size) / w, v + (warp * size) / h, cell);
    const lean = hash(cell.id, 1, 103) * 2 - 1;
    const side = hash(cell.id, 2, 107) * 2 - 1;
    scale(out, 1 + amount * (0.75 * lean + 0.5 * (cell.x * side + cell.y * lean)));
    out.rough += 0.12 * side;
  };
}

/** One veneer sheet. The grain runs up the drawing. */
function woodPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const dark = sheet.hex("dark", "#5a3a20");
  const rings = Math.round(num("rings", 8));
  const sway = noise(3, 1, 109);
  const wobble = noise(6, 5, 111);
  const fibre = noise(w / 1.6, h / 90, 113);
  const strand = noise(w / 7, h / 300, 127);
  const pore = noise(w / 1.1, h / 22, 131);
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const phase = u * rings + 4 * (sway(u, v) - 0.5) + 0.5 * (wobble(u, v) - 0.5);
    const t = phase - Math.floor(phase);
    // Late wood: darkens slowly and ends at once.
    const ring = t < 0.86 ? Math.pow(t / 0.86, 3) : (1 - t) / 0.14;
    const pores = clamp01((pore(u, v) - 0.72) * 4);
    const mark =
      0.3 * ring + 0.3 * (fibre(u, v) - 0.5) + 0.42 * (strand(u, v) - 0.5) + 0.25 * pores;
    // Kept around zero, so that the sheet averages the colour of the material.
    const m = mark - 0.115;
    if (m > 0) blend(out, dark, Math.min(1, m));
    else scale(out, 1 - 0.55 * m);
    out.rough += 0.12 * pores;
    out.height = -0.06 * pores - 0.02 * ring;
  };
}

/** Packed crystals of three minerals. */
function granitePainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const size = num("size", 5);
  const light = sheet.hex("light", "#dddddd");
  const dark = sheet.hex("dark", "#222222");
  const big = cells(w / size, h / size, 137);
  const small = cells((w / size) * 2.2, (h / size) * 2.2, 139);
  const patch = fbm(w / 60, h / 60, 3, 149);
  const bend = noise(w / 3, h / 3, 151);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const warp = ((bend(u, v) - 0.5) * size * 0.7) / w;
    const lean = 0.2 * (patch(u, v) - 0.5);
    big(u + warp, v - warp, cell);
    const a = hash(cell.id, 1, 157) + lean;
    scale(out, 0.86 + 0.28 * hash(cell.id, 4, 163));
    if (a > 0.72) blend(out, light, 0.6);
    small(u - warp, v + warp, cell);
    const b = hash(cell.id, 2, 167) - lean;
    if (b > 0.78) blend(out, dark, 0.7);
    else if (b < 0.12) blend(out, light, 0.45);
  };
}

/** Marble chips of several sizes in a light cement. */
function terrazzoPainter(sheet: Sheet): Painter {
  const { w, h, px, num } = sheet;
  const size = num("size", 20);
  const ground = sheet.hex("ground", "#dddddd");
  const chips = sheet.text("chips", "#888888").split(",").map(parseHex);
  const layers = [1, 2.3].map((k, i) => ({
    side: size / k,
    find: cells((w * k) / size, (h * k) / size, 173 + i * 6),
  }));
  const bend = noise(w / 5, h / 5, 191);
  const cloud = fbm(w / 40, h / 40, 3, 193);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const warp = bend(u, v) - 0.5;
    blend(out, ground, 1);
    scale(out, 1 + 0.05 * (cloud(u, v) - 0.5));
    layers.forEach(({ side, find }, i) => {
      find(u + (warp * 0.35 * side) / w, v - (warp * 0.35 * side) / h, cell);
      if (hash(cell.id, 1 + i, 197) > 0.62) return;
      const chip = chips[Math.floor(hash(cell.id, 3 + i, 199) * chips.length)];
      if (!chip) return;
      // Angular: the measure mixes a square, turned per chip, with a circle.
      const turn = hash(cell.id, 5 + i, 211) * Math.PI;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const reach = Math.max(
        Math.abs(cell.x * c + cell.y * s),
        1.4 * Math.abs(cell.y * c - cell.x * s),
      );
      const radius = 0.2 + 0.2 * hash(cell.id, 7 + i, 223);
      blend(out, chip, 0.85 * soft(radius, 0.6 * reach + 0.4 * cell.d, px / side));
    });
  };
}

/** Resin floor: smooth, with a pinch of coloured flakes. */
function flakePainter(sheet: Sheet): Painter {
  const { w, h, px, num } = sheet;
  const size = num("size", 5);
  const density = num("density", 0.2);
  const light = sheet.hex("light", "#cccccc");
  const dark = sheet.hex("dark", "#444444");
  const find = cells(w / size, h / size, 227);
  const cloud = fbm(w / 200, h / 200, 3, 229);
  const ripple = fbm(w / 40, h / 40, 2, 233);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    scale(out, 1 + 0.06 * (cloud(u, v) - 0.5));
    find(u, v, cell);
    const pick = hash(cell.id, 1, 239);
    if (pick < density) {
      const radius = 0.2 + 0.25 * hash(cell.id, 3, 241);
      blend(out, pick < density / 2 ? light : dark, 0.7 * soft(radius, cell.d, px / size));
    }
    out.height = 0.12 * ripple(u, v);
  };
}

// ---------------------------------------------------------------------------------------------
// Small tools. Every noise takes u, v in repeats and wraps at 1, which is what makes it seamless.

type Field = (u: number, v: number) => number;

/** Integer hash to 0..1. Only integer operations: the same in every engine. */
function hash(a: number, b: number, seed: number): number {
  let n = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Value noise with a whole number of cells per repeat, 0..1. */
function noise(cellsU: number, cellsV: number, seed: number): Field {
  const nu = Math.max(1, Math.round(cellsU));
  const nv = Math.max(1, Math.round(cellsV));
  return (u, v) => {
    const x = u * nu;
    const y = v * nv;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = ease(x - xi);
    const fy = ease(y - yi);
    const x0 = wrap(xi, nu);
    const x1 = wrap(xi + 1, nu);
    const y0 = wrap(yi, nv);
    const y1 = wrap(yi + 1, nv);
    return mix(
      mix(hash(x0, y0, seed), hash(x1, y0, seed), fx),
      mix(hash(x0, y1, seed), hash(x1, y1, seed), fx),
      fy,
    );
  };
}

/** Several noises, each twice as fine and half as strong, 0..1. */
function fbm(cellsU: number, cellsV: number, octaves: number, seed: number): Field {
  const layers = Array.from({ length: octaves }, (_, i) =>
    noise(
      Math.max(1, Math.round(cellsU)) * 2 ** i,
      Math.max(1, Math.round(cellsV)) * 2 ** i,
      seed + i,
    ),
  );
  const total = 2 - 2 ** (1 - octaves);
  return (u, v) => {
    let sum = 0;
    let weight = 1;
    for (const layer of layers) {
      sum += weight * layer(u, v);
      weight /= 2;
    }
    return sum / total;
  };
}

/** Nearest of a set of scattered points: its id, distance and offset, in cells. */
interface Cell {
  id: number;
  d: number;
  x: number;
  y: number;
}
function cells(cellsU: number, cellsV: number, seed: number) {
  const nu = Math.max(2, Math.round(cellsU));
  const nv = Math.max(2, Math.round(cellsV));
  return (u: number, v: number, out: Cell): void => {
    const x = u * nu;
    const y = v * nv;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let best = Infinity;
    for (let j = yi - 1; j <= yi + 1; j += 1) {
      for (let i = xi - 1; i <= xi + 1; i += 1) {
        const id = wrap(i, nu) + wrap(j, nv) * nu;
        const dx = x - i - 0.15 - 0.7 * hash(id, 1, seed);
        const dy = y - j - 0.15 - 0.7 * hash(id, 2, seed);
        const d = dx * dx + dy * dy;
        if (d < best) {
          best = d;
          out.id = id;
          out.x = dx;
          out.y = dy;
        }
      }
    }
    out.d = Math.sqrt(best);
  };
}

const wrap = (i: number, n: number): number => ((i % n) + n) % n;
const ease = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** Distance to the nearest line of a grid that has one at 0. */
const toLine = (x: number, step: number): number => Math.abs(x - Math.round(x / step) * step);

/** How much of a pixel a band of that width covers. Keeps thin joints visible from far away. */
const cover = (distance: number, band: number, pixel: number): number =>
  Math.min(1, band / pixel, Math.max(0, (band / 2 + pixel / 2 - distance) / pixel));

/** 1 inside a radius, with an edge one pixel wide. */
const soft = (radius: number, distance: number, pixel: number): number =>
  clamp01((radius - distance) / Math.max(pixel, 1e-6) + 0.5);

function scale(out: Sample, tone: number): void {
  out.r *= tone;
  out.g *= tone;
  out.b *= tone;
}
function blend(out: Sample, to: Rgb, t: number): void {
  out.r = mix(out.r, to[0], t);
  out.g = mix(out.g, to[1], t);
  out.b = mix(out.b, to[2], t);
}
function parseHex(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
