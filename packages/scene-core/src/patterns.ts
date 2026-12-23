import { type Rgb, rgbOf as parseHex } from "./colours.ts";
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

/** What a pattern says about one point. `tone` multiplies the colour; height in mm. */
interface Sample {
  r: number;
  g: number;
  b: number;
  rough: number;
  height: number;
  /** 1 bare metal, 0 anything else: verdigris on copper is not a metal. */
  metal: number;
}

interface Sheet {
  readonly w: number;
  readonly h: number;
  /** Size of one pixel, mm. */
  readonly px: number;
  readonly py: number;
  readonly base: Rgb;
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
  const [fineX, fineY] = pixelsPerTile(texture);
  const side = (part: number, fine: number): number =>
    Math.max(4, Math.min(size, Math.max(Math.round((size * part) / Math.max(w, h)), fine)));
  const width = side(w, fineX);
  const height = side(h, fineY);
  const px = w / width;
  const py = h / height;
  const paint = painterOf(material, px, py);

  const color = new Uint8ClampedArray(width * height * 4);
  const roughness = new Uint8ClampedArray(width * height * 4);
  const relief = new Float32Array(width * height);
  const s = blank();
  for (let j = 0, i = 0; j < height; j += 1) {
    for (let k = 0; k < width; k += 1, i += 1) {
      reset(s, material);
      paint((k + 0.5) * px, (j + 0.5) * py, s);
      const o = i * 4;
      color[o] = s.r * 255;
      color[o + 1] = s.g * 255;
      color[o + 2] = s.b * 255;
      color[o + 3] = 255;
      roughness[o] = 255;
      roughness[o + 1] = clamp01(Math.max(0.03, s.rough)) * 255;
      roughness[o + 2] = s.metal * 255;
      roughness[o + 3] = 255;
      relief[i] = s.height;
    }
  }
  return { width, height, color, roughness, normal: normals(relief, width, height, px, py) };
}

/** The finish at one point, in mm from the top left corner, with no pixels in between. */
export function patternAt(material: Material): (x: number, y: number) => Readonly<Sample> {
  const paint = material.texture && painterOf(material, 1e-6, 1e-6);
  return (x, y) => {
    const out = blank();
    reset(out, material);
    paint?.(x, y, out);
    return out;
  };
}

const blank = (): Sample => ({ r: 0, g: 0, b: 0, rough: 0, height: 0, metal: 0 });

function reset(s: Sample, material: Material): void {
  [s.r, s.g, s.b] = material.color;
  s.rough = material.roughness;
  s.height = 0;
  s.metal = material.metalness;
}

function painterOf(material: Material, px: number, py: number): Painter {
  const {
    tile_mm,
    pattern,
    params = {},
  } = material.texture ?? { tile_mm: { w: 1, h: 1 }, pattern: "" };
  const make = Object.hasOwn(PAINTERS, pattern) ? PAINTERS[pattern] : undefined;
  if (!make) throw new Error(`Unknown pattern "${pattern}" in ${material.key}`);
  const text = (name: string, fallback: string) => String(params[name] ?? fallback);
  return make({
    w: tile_mm.w,
    h: tile_mm.h,
    px,
    py,
    base: material.color,
    num: (name, fallback) => Number(params[name] ?? fallback),
    hex: (name, fallback) => parseHex(text(name, fallback)),
    text,
  });
}

/** Pixels that a repeat needs, across and up, for its narrowest tile to have at least eight. */
function pixelsPerTile({ tile_mm: { w, h }, params = {} }: NonNullable<Material["texture"]>) {
  const tw = Number(params.tile_w ?? 0);
  const th = Number(params.tile_h ?? 0);
  if (!tw || !th) return [0, 0] as const;
  const least = params.laying === "herringbone" ? Math.min(tw, th) : 0;
  return [Math.ceil((8 * w) / (least || tw)), Math.ceil((8 * h) / (least || th))] as const;
}

function normals(
  relief: Float32Array,
  width: number,
  height: number,
  px: number,
  py: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const read = (k: number, j: number) => relief[j * width + k] ?? 0;
  for (let j = 0; j < height; j += 1) {
    const up = (j + height - 1) % height;
    const down = (j + 1) % height;
    for (let k = 0; k < width; k += 1) {
      const dx = (read((k + 1) % width, j) - read((k + width - 1) % width, j)) / (2 * px);
      const dy = (read(k, up) - read(k, down)) / (2 * py);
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
  body: bodyPainter,
  marble: marblePainter,
  trowel: trowelPainter,
  polish: polishPainter,
  hammered: hammeredPainter,
  patina: patinaPainter,
  tread: treadPainter,
  studs: studsPainter,
};

export type Laying = "grid" | "brick" | "herringbone";

/** How many tiles make a repeat: enough for their differences not to read as a pattern. */
const countOf = (side: number): number =>
  side > 1300 ? 1 : side > 600 ? 2 : side >= 400 ? 3 : Math.min(32, Math.ceil(1200 / side));

/**
 * The repeat of a tile of any size, laid in any way. `w` x `h` is the step from one joint to the
 * next, which is how tiles are sold and counted: the joint is inside it.
 *
 * Herringbone is drawn turned 45 degrees, with its zigzag going up. That is how a floor of it is
 * laid along a room, and it is the only frame where its repeat is a rectangle for ANY size of
 * tile: the pattern moves onto itself by (short, short) and by (long, -long), which are square to
 * each other. With `rotation: 45` the tiles go parallel to the walls.
 */
export function tileRepeat(
  tile: { readonly w: number; readonly h: number },
  laying: Laying,
  /** Each course starts where it falls, as boards are laid, and not at a half or a third. */
  free = false,
): {
  tile_mm: { w: number; h: number };
  params: { tile_w: number; tile_h: number; laying: Laying; stagger?: string };
} {
  const { w, h } = tile;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const params = { tile_w: w, tile_h: h, laying };
  if (laying === "herringbone") {
    const across = short * Math.SQRT2;
    const up = long * Math.SQRT2;
    return { tile_mm: { w: across * countOf(across), h: up * countOf(up) }, params };
  }
  let cols = countOf(w);
  let rows = countOf(h);
  if (laying === "grid") return { tile_mm: { w: w * cols, h: h * rows }, params };
  // A thin long tile sags in the middle: it is laid at a third, and not at half.
  const steps = free ? 1 : long >= 3 * short ? 3 : 2;
  if (h > w) cols = Math.ceil(cols / steps) * steps;
  else rows = Math.ceil(rows / steps) * steps;
  const stagger = free ? "free" : steps === 3 ? "third" : "half";
  return { tile_mm: { w: w * cols, h: h * rows }, params: { ...params, stagger } };
}

/** Where a point falls: which tile, how far along it, and how far from its joints. */
interface Spot {
  id: number;
  /** From the corner of the tile, mm. `t` goes along `h`, or along the long side in herringbone. */
  s: number;
  t: number;
  /** To the middle of the nearest joint, on each axis. */
  ds: number;
  dt: number;
}
type Finder = (x: number, y: number, out: Spot) => void;

function gridFinder(sheet: Sheet, tw: number, th: number): Finder {
  const cols = Math.max(1, Math.round(sheet.w / tw));
  const rows = th ? Math.max(1, Math.round(sheet.h / th)) : 1;
  const brick = sheet.text("laying", "grid") === "brick";
  const stagger = sheet.text("stagger", "half");
  const steps = stagger === "third" ? 3 : 2;
  const shift = (course: number): number => {
    if (!brick) return 0;
    if (stagger !== "free") return (course % steps) / steps;
    // Never near the joint of the course beside it.
    return wrapUnit(course * 0.382 + 0.16 * hash(course, 9, 251));
  };
  // Courses run along the long side.
  const upright = th > tw;
  return (x, y, out) => {
    let col: number;
    let row: number;
    if (upright) {
      col = Math.floor(x / tw);
      out.s = x - col * tw;
      col = wrap(col, cols);
      const along = y + shift(col) * th;
      row = Math.floor(along / th);
      out.t = along - row * th;
      row = wrap(row, rows);
    } else {
      row = th ? Math.floor(y / th) : 0;
      out.t = y - row * th;
      row = wrap(row, rows);
      const along = x + shift(row) * tw;
      col = Math.floor(along / tw);
      out.s = along - col * tw;
      col = wrap(col, cols);
    }
    out.id = col + row * cols;
    out.ds = Math.min(out.s, tw - out.s);
    out.dt = th ? Math.min(out.t, th - out.t) : Infinity;
  };
}

/** See `tileRepeat`. A lying tile and a standing one move together along (S, S) and (L, -L). */
function herringboneFinder(sheet: Sheet, long: number, short: number): Finder {
  const across = Math.max(1, Math.round(sheet.w / (short * Math.SQRT2)));
  const up = Math.max(1, Math.round(sheet.h / (long * Math.SQRT2)));
  return (x, y, out) => {
    const p = (x + y) / Math.SQRT2;
    const q = (x - y) / Math.SQRT2;
    const near = Math.floor(y / (long * Math.SQRT2));
    for (let b = near - 1; b <= near + 1; b += 1) {
      let a = Math.floor((q + b * long) / short);
      let t = p - a * short - b * long;
      let s = q + b * long - a * short;
      let standing = 0;
      if (t < 0 || t >= long) {
        a = Math.floor((p - (b + 1) * long) / short);
        s = p - (b + 1) * long - a * short;
        t = q - (a + 1) * short + (b + 1) * long;
        standing = 1;
        if (t < 0 || t >= long) continue;
      }
      out.id = 2 * (wrap(a, across) + wrap(b, up) * across) + standing;
      out.s = s;
      out.t = t;
      out.ds = Math.min(s, short - s);
      out.dt = Math.min(t, long - t);
      return;
    }
  };
}

/** Side of the slab or the log that tiles are cut from, mm. */
const SLAB = 2400;
/** The slab comes round: a tile cut across its edge is whole. */
const CUTS = 64;

/**
 * Tiles, boards or panels with a joint. `tile_h: 0` leaves only the vertical joints. `face` is the
 * pattern each one is cut from, every one from another place, so no two are the same.
 */
function tilePainter(sheet: Sheet): Painter {
  const { w, h, px, py, num } = sheet;
  const tw = num("tile_w", w);
  const th = num("tile_h", 0);
  const joint = num("joint", 3);
  const jointColor = sheet.hex("joint_color", "#999999");
  const vary = num("vary", 0);
  const edge = num("edge", 1.5);
  const dome = num("dome", edge > 3 ? 1.4 : 0.6);
  const herringbone = sheet.text("laying", "grid") === "herringbone";
  const find = herringbone
    ? herringboneFinder(sheet, Math.max(tw, th), Math.min(tw, th))
    : gridFinder(sheet, tw, th);
  const face = sheet.text("face", "body");
  const cut = Object.hasOwn(PAINTERS, face) ? PAINTERS[face] : undefined;
  if (!cut || cut === tilePainter) throw new Error(`Unknown face "${face}"`);
  const inside = cut({ ...sheet, w: SLAB, h: SLAB });
  // The grain of a board goes along it, however it is laid.
  const swap = !herringbone && face === "wood" && tw > th;
  const pixel = herringbone ? Math.hypot(px, py) / Math.SQRT2 : 0;
  const spot: Spot = { id: 0, s: 0, t: 0, ds: 0, dt: 0 };
  const sand = noise(w / 4, h / 4, 19);
  return (x, y, out) => {
    find(x, y, spot);
    const { id, ds, dt } = spot;
    const [s, t] = swap ? [spot.t, spot.s] : [spot.s, spot.t];
    inside(
      s + (Math.floor(hash(id, 1, 7) * CUTS) * SLAB) / CUTS,
      t + (Math.floor(hash(id, 2, 13) * CUTS) * SLAB) / CUTS,
      out,
    );
    scale(out, 1 + vary * (2 * hash(id, 3, 5) - 1));
    const gap = Math.max(cover(ds, joint, pixel || px), cover(dt, joint, pixel || py));
    // Mortar is sandy, and never one flat colour.
    const mortar = 1 + 0.1 * (sand(x / w, y / h) - 0.5);
    out.r = mix(out.r, jointColor[0] * mortar, gap);
    out.g = mix(out.g, jointColor[1] * mortar, gap);
    out.b = mix(out.b, jointColor[2] * mortar, gap);
    out.rough = mix(out.rough, 0.9, gap);
    out.metal = mix(out.metal, 0, gap);
    // The glaze falls towards the joint over `edge` mm.
    const k = clamp01((Math.min(ds, dt) - joint / 2) / edge);
    out.height = out.height * k + (edge > 3 ? k : k * (2 - k)) * dome;
  };
}

/** Fired clay or pressed stone: soft clouds, and the shine changes a little with them. */
function bodyPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const mottle = num("mottle", 0);
  const speckle = num("speckle", 0);
  const wave = num("wave", 0);
  const cloud = fbm(w / 200, h / 200, 4, 11);
  const grain = noise(w / 2.5, h / 2.5, 17);
  const flow = fbm(w / 70, h / 70, 2, 21);
  return (x, y, out) => {
    const c = cloud(x / w, y / h) - 0.5;
    let tone = 1 + mottle * 2 * c;
    if (speckle) tone += speckle * 2 * (grain(x / w, y / h) - 0.5);
    scale(out, tone);
    out.rough *= 1 + 0.5 * c;
    if (wave) out.height = wave * flow(x / w, y / h);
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
  // Counted on 600 mm.
  const rings = Math.max(1, Math.round((num("rings", 8) * w) / 600));
  const sway = noise(w / 200, h / 1200, 109);
  const wobble = noise(w / 100, h / 240, 111);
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

/**
 * Marble: a few strong veins that run across the slab and fade in and out, thinner ones that
 * branch from them, and a soft shadow of the same grey around.
 */
function marblePainter(sheet: Sheet): Painter {
  const { w, h, px, num } = sheet;
  const vein = sheet.hex("vein", "#8c8f92");
  const strength = num("strength", 0.7);
  const bend = fbm(w / 420, h / 420, 4, 301);
  const bendToo = fbm(w / 420, h / 420, 4, 307);
  const broad = turned(w, h, 1500, 420, 311);
  const thin = turned(w, h, 700, 230, 313);
  const fade = fbm(w / 380, h / 380, 2, 317);
  const cloud = fbm(w / 300, h / 300, 4, 331);
  const grain = noise(w / 2, h / 2, 337);
  const line = (field: number, width: number): number => {
    const d = Math.abs(field - 0.5);
    return Math.exp(-d / Math.max(width, px / 900));
  };
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const du = ((bend(u, v) - 0.5) * 520) / w;
    const dv = ((bendToo(u, v) - 0.5) * 520) / h;
    const f = fade(u, v);
    const on = clamp01((f - 0.36) * 3.2);
    const main = broad(u + du, v + dv);
    const small = thin(u + du * 0.7, v + dv * 0.7);
    const strong = line(main, 0.004 + 0.022 * on * on) * (0.25 + 0.75 * on);
    const halo = line(main, 0.1) * 0.22;
    const fine = line(small, 0.006) * 0.42 * clamp01((0.62 - f) * 4);
    const soft = clamp01((cloud(u, v) - 0.45) * 1.6) * 0.2;
    scale(out, 1 + 0.015 * (grain(u, v) - 0.5));
    blend(out, vein, strength * clamp01(strong + halo + fine + soft));
    out.rough *= 1 + 0.4 * strong;
  };
}

/** Thin cement put on by hand: overlapping passes of the trowel, each in its own direction. */
function trowelPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const amount = num("amount", 0.1);
  const clouds = fbm(w / 600, h / 600, 4, 401);
  const turns = [
    [1, 2, -2, 1],
    [2, -1, 1, 2],
    [1, -1, 1, 1],
  ] as const;
  const passes = turns.map((m, i) => ({
    streak: turned(w, h, 520, 55, 409 + 10 * i, m),
    where: fbm(w / 260, h / 260, 2, 419 + 10 * i),
  }));
  const fine = noise(w / 2.5, h / 2.5, 463);
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    let sum = 0;
    let weight = 0;
    let edge = 0;
    for (const { streak, where } of passes) {
      const here = where(u, v);
      // The pass that is on top hides most of the others.
      const k = Math.exp(14 * (here - 0.5));
      sum += k * (streak(u, v) - 0.5);
      weight += k;
      edge = Math.max(edge, here);
    }
    const sweep = sum / weight;
    const cloud = clouds(u, v) - 0.5;
    scale(out, 1 + 1.7 * amount * cloud + amount * sweep + 0.6 * amount * (0.58 - edge));
    scale(out, 1 + 0.02 * (fine(u, v) - 0.5));
    out.rough += 0.22 * sweep + 0.18 * cloud;
    out.height = 0.12 * sweep;
  };
}

/** Metal or resin that is polished and used: no drawing, only a shine that is not even. */
function polishPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const amount = num("amount", 0.05);
  const warm = num("tint", 0);
  const cloud = fbm(w / 170, h / 170, 4, 501);
  const other = fbm(w / 240, h / 240, 3, 509);
  const wipe = [turned(w, h, 260, 3, 521, [1, 1, -1, 1]), turned(w, h, 300, 3, 523, [1, -2, 2, 1])];
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const c = cloud(u, v) - 0.5;
    const lines = wipe.reduce((sum, f) => sum + Math.max(0, f(u, v) - 0.7), 0);
    out.rough += 1.4 * amount * c + 0.5 * amount * lines;
    // Heat and hands turn copper and brass a little redder in places.
    const t = warm * (other(u, v) - 0.5);
    out.r *= 1 + 0.3 * t;
    out.g *= 1 - t;
    out.b *= 1 - 1.6 * t;
    scale(out, 1 + 0.25 * amount * c);
    out.height = 0.02 * c;
  };
}

/** Beaten by hand: round marks side by side, each a shallow bowl. */
function hammeredPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const size = num("size", 16);
  const depth = num("depth", 0.7);
  const marks = cells(w / size, h / size, 601);
  const polish = polishPainter(sheet);
  const cell = { id: 0, d: 0, x: 0, y: 0 };
  return (x, y, out) => {
    polish(x, y, out);
    marks(x / w, y / h, cell);
    const d = Math.min(1, cell.d);
    out.height += depth * (0.75 + 0.5 * hash(cell.id, 4, 607)) * d * d;
    // The ridges are rubbed bright, and the bottom keeps a little of the dark.
    scale(out, 0.95 + 0.14 * d * d);
    out.rough += 0.05 * (1 - d);
  };
}

/** Old copper or brass: brown skin, bright where it is touched, and green salts if `green` > 0. */
function patinaPainter(sheet: Sheet): Painter {
  const { w, h, num } = sheet;
  const dark = sheet.hex("dark", "#4a2e24");
  const bright = sheet.hex("bright", "#c98a68");
  const salt = sheet.hex("salt", "#7fa595");
  const green = num("green", 0);
  const skin = fbm(w / 190, h / 190, 5, 701);
  const worn = fbm(w / 260, h / 260, 5, 709);
  const crust = fbm(w / 150, h / 150, 6, 719);
  const grit = noise(w / 2.2, h / 2.2, 727);
  return (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const g = grit(u, v) - 0.5;
    const s = skin(u, v) - 0.5;
    blend(out, dark, clamp01(0.14 + 1.1 * s));
    const rub = clamp01((worn(u, v) - 0.54) * 4);
    blend(out, bright, 0.35 * rub);
    out.rough += 0.45 * s - 0.12 * rub + 0.05 * g;
    const scab = clamp01((crust(u, v) + 0.06 * g - (0.66 - 0.2 * green)) * 9);
    if (scab > 0 && green > 0) {
      blend(out, salt, 0.6 * scab);
      out.rough = mix(out.rough, 0.88, scab);
      out.metal *= 1 - 0.9 * scab;
      out.height = 0.12 * scab;
    }
    scale(out, 1 + 0.06 * g);
  };
}

/** Tread plate: raised almonds, turned one way and the other. */
function treadPainter(sheet: Sheet): Painter {
  const { num } = sheet;
  const step = num("step", 25);
  const polish = polishPainter(sheet);
  return (x, y, out) => {
    polish(x, y, out);
    const i = Math.floor(x / step);
    const j = Math.floor(y / step);
    const cx = x - (i + 0.5) * step;
    const cy = y - (j + 0.5) * step;
    const way = wrap(i + j, 2) ? 1 : -1;
    const along = (cx + way * cy) / Math.SQRT2 / (step * 0.56);
    const over = (cx * way - cy) / Math.SQRT2 / (step * 0.15);
    const body = 1 - along * along - Math.abs(over);
    const k = ease(clamp01(body * 1.8));
    out.height += 1.3 * k;
    // Feet polish the top and leave dirt between.
    scale(out, 0.93 + 0.1 * k);
    out.rough += 0.06 - 0.12 * k;
  };
}

/** Rubber with round studs. */
function studsPainter(sheet: Sheet): Painter {
  const { w, h, px, num } = sheet;
  const step = num("step", 32);
  const radius = num("radius", 11.5);
  const dust = fbm(w / 120, h / 120, 4, 801);
  const grain = noise(w / 1.6, h / 1.6, 809);
  return (x, y, out) => {
    const r = Math.hypot(toLine(x - step / 2, step), toLine(y - step / 2, step));
    const k = ease(clamp01((radius - r) / Math.max(1.2, px) + 0.5));
    const d = dust(x / w, y / h) - 0.5;
    scale(out, 0.96 + 0.08 * k + 0.12 * d + 0.05 * (grain(x / w, y / h) - 0.5));
    out.rough += 0.12 * d - 0.08 * k;
    out.height = 0.9 * k + 0.02 * grain(x / w, y / h);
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

/**
 * Noise stretched along a direction that is not one of the axes: cells of `along` x `across` mm.
 * The matrix takes whole numbers, and that is why it still closes at the edges of the repeat.
 */
function turned(
  w: number,
  h: number,
  along: number,
  across: number,
  seed: number,
  [a, b, c, d]: readonly [number, number, number, number] = [1, 1, -1, 2],
): Field {
  const f = fbm(w / Math.hypot(a, b) / along, w / Math.hypot(c, d) / across, 3, seed);
  return (u, v) => f(a * u + b * v, c * u + d * v);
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
const wrapUnit = (t: number): number => t - Math.floor(t);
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
