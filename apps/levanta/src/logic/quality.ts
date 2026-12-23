/** A small grey copy of a photo, one byte per pixel. */
export interface Grey {
  width: number;
  height: number;
  data: Uint8Array;
}

export type Flaw = "dark" | "burnt" | "blurry" | "same";

/** Starting points: tried with made-up images, not yet in a real kitchen. */
export const LIMITS = {
  /** Mean brightness, 0 to 255. Below, a photo has more noise than wall. */
  dark_mean: 40,
  /** Part of the photo that is plain white. A window alone does not reach it. */
  burnt_part: 0.35,
  burnt_from: 250,
  /** How many pixels of the copy the cleanest edges take to go from one side to the other. */
  edge_width: 4.5,
  /** Degrees per second while the photo was being taken. */
  turning: 60,
  /** Mean difference with the last kept photo, 0 to 255. */
  same: 4,
} as const;

/** The usual weights for how bright each colour looks. */
export function toGrey(rgba: Uint8Array, width: number, height: number): Grey {
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const at = i * 4;
    data[i] =
      0.299 * (rgba[at] as number) +
      0.587 * (rgba[at + 1] as number) +
      0.114 * (rgba[at + 2] as number);
  }
  return { width, height, data };
}

/** An edge changes at least this much, 0 to 255, and at least this much per pixel. */
const EDGE_RISE = 20;
const EDGE_STEP = 2;
/** Wider than this it is a shadow, not an edge that moved. A shake that strong shows in the gyroscope. */
const SHADOW = 16;
/** With fewer edges than this a direction says nothing. */
const FEW_EDGES = 8;

/** How wide each edge is along one direction: its whole rise over its steepest step. */
function edgesAlong({ width, height, data }: Grey, across: boolean): number[] {
  const [lines, length] = across ? [height, width] : [width, height];
  const [line, step] = across ? [width, 1] : [1, width];
  const at = (i: number) => data[i] as number;
  const widths: number[] = [];
  for (let l = 1; l < lines - 1; l++) {
    let rise = 0;
    let steepest = 0;
    let where = 0;
    for (let k = 1; k <= length; k++) {
      const i = l * line + k * step;
      const change = k < length ? at(i) - at(i - step) : 0;
      if (Math.abs(change) >= EDGE_STEP && change * rise >= 0) {
        rise += change;
        if (Math.abs(change) > Math.abs(steepest)) [steepest, where] = [change, i];
        continue;
      }
      if (Math.abs(rise) >= EDGE_RISE) {
        // An edge that runs almost along this direction looks wide without being blurry.
        const sideways = Math.abs(at(where + line) - at(where - line)) / 2;
        const wide = rise / steepest;
        if (sideways <= Math.abs(steepest) && wide <= SHADOW) widths.push(wide);
      }
      [rise, steepest] = Math.abs(change) >= EDGE_STEP ? [change, change] : [0, 0];
      where = i;
    }
  }
  return widths;
}

/**
 * Width of the cleanest edges: shadows are always soft, but in a sharp photo something is not. A
 * shake smears one direction and leaves the other clean, so the worst of the two counts. null: too
 * smooth to judge, such as a bare wall.
 */
export function edgeWidth(photo: Grey): number | null {
  const both = [true, false]
    .map((across) => edgesAlong(photo, across).sort((a, b) => a - b))
    .filter((widths) => widths.length >= FEW_EDGES)
    .map((widths) => widths[Math.floor(widths.length / 5)] as number);
  return both.length > 0 ? Math.max(...both) : null;
}

/** Mean difference, looking at blocks and not at pixels so that noise does not count. */
export function difference(a: Grey, b: Grey): number {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  const blocks = 24;
  const sums = (photo: Grey) => {
    const sum = new Float64Array(blocks * blocks);
    const count = new Float64Array(blocks * blocks);
    for (let y = 0; y < photo.height; y++) {
      for (let x = 0; x < photo.width; x++) {
        const block =
          Math.floor((y * blocks) / photo.height) * blocks + Math.floor((x * blocks) / photo.width);
        sum[block] = (sum[block] as number) + (photo.data[y * photo.width + x] as number);
        count[block] = (count[block] as number) + 1;
      }
    }
    return sum.map((value, i) => value / Math.max(1, count[i] as number));
  };
  const [p, q] = [sums(a), sums(b)];
  return p.reduce((total, value, i) => total + Math.abs(value - (q[i] as number)), 0) / p.length;
}

/** What is wrong with a photo, or null. Only one thing is said, in this order. */
export function judge(photo: Grey, last: Grey | null, turning: number): Flaw | null {
  const { data } = photo;
  let sum = 0;
  let white = 0;
  for (const value of data) {
    sum += value;
    if (value >= LIMITS.burnt_from) white++;
  }
  if (sum / data.length < LIMITS.dark_mean) return "dark";
  if (white / data.length > LIMITS.burnt_part) return "burnt";
  if (turning > LIMITS.turning) return "blurry";
  if ((edgeWidth(photo) ?? 0) > LIMITS.edge_width) return "blurry";
  if (last && difference(photo, last) < LIMITS.same) return "same";
  return null;
}
