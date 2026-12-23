import {
  cap,
  cells,
  inset,
  levels,
  mid,
  part,
  span,
  type Kit,
  type Look,
  type Range,
} from "./kit.ts";

/**
 * What holds a piece up to `height`: round legs, four plus two for each extra bay. Without legs, a
 * closed plinth down to the floor, or brackets on the wall. Returns the clear x between legs, bay
 * by bay.
 */
export function legs(k: Kit, height: number, radius = 20, bays = 1): Range[] {
  if (k.build.stand === "base") plinth(k, height);
  if (k.build.stand === "wall") {
    const thick = cap(15, 0.015, k.w);
    const edge = 0.005 * k.w;
    bracket(k, 1, [-k.W + edge, -k.W + edge + thick], height);
    bracket(k, 2, [k.W - edge - thick, k.W - edge], height);
  }
  if (k.build.stand !== undefined) return [];
  const r = Math.min(radius, 0.06 * k.w, 0.06 * k.d);
  const off = cap(15, 0.03, Math.min(k.w, k.d)) + r;
  const asked = k.count("leg", 2 * bays + 2);
  if (asked !== 2 * bays + 2) return someLegs(k, asked, height, r, off);
  const step = (k.w - 2 * off) / bays;
  let n = 0;
  for (let i = 0; i <= bays; i++) {
    for (const y of [-k.D + off, k.D - off]) {
      k.tube(`leg_${++n}`, "steel_dark", "z", [-k.W + off + i * step, y], [0, height], r);
    }
  }
  return Array.from({ length: bays }, (_, i): Range => {
    const from = -k.W + off + i * step;
    return [from + r, from + step - r];
  });
}

/** Another number of legs: in pairs from the left, and the odd one in the middle of the depth. */
function someLegs(k: Kit, count: number, height: number, r: number, off: number): Range[] {
  const pairs = count > 2;
  const columns = pairs ? Math.ceil(count / 2) : count;
  const at = (i: number): number =>
    columns === 1 ? 0 : -k.W + off + (i * (k.w - 2 * off)) / (columns - 1);
  let n = 0;
  for (let i = 0; i < columns; i++) {
    const both = pairs && n + 2 <= count;
    for (const y of both ? [-k.D + off, k.D - off] : [0]) {
      k.tube(`leg_${++n}`, "steel_dark", "z", [at(i), y], [0, height], r);
    }
  }
  // Shelves go from one end to the other: between legs only when there are legs at both ends.
  if (columns < 2) return [inset([-k.W, k.W], 0.02 * k.w)];
  return Array.from({ length: columns - 1 }, (_, i): Range => [at(i) + r, at(i + 1) - r]);
}

/**
 * Shelves under a worktop, one part per level and one solid per bay. The usual one is at `usual`;
 * several share the height up to `under`.
 */
export function lowerShelves(
  k: Kit,
  bays: readonly Range[],
  y: Range,
  usual: number,
  under: number,
): void {
  const n = k.count("shelf", hasShelf(k) ? 1 : 0);
  const low = n > 1 ? Math.min(usual, (0.6 * under) / n) : usual;
  const thick =
    n > 1 ? Math.min(cap(30, 0.04, k.h), (0.4 * (under - low)) / n) : cap(30, 0.04, k.h);
  // Without legs there are no bays, but a shelf that was asked for goes anyway.
  const across = bays.length > 0 ? bays : [inset([-k.W, k.W], 0.04 * k.w)];
  levels([low, under], n).forEach((z, i) => tier(k, i + 1, across, y, [z, z + thick]));
}

/** One level: the first bay carries its name and the others are more of the same part. */
export function tier(k: Kit, n: number, bays: readonly Range[], y: Range, z: Range): void {
  bays.forEach((x, i) => {
    const name = i === 0 ? `shelf_${n}` : `shelf_${n}_b${i + 1}`;
    k.box(name, "steel", x, y, z);
  });
}

/** Four thin panels, set back a little: hollow, so what hangs inside does not clash with them. */
function plinth(k: Kit, height: number): void {
  const t = cap(15, 0.015, Math.min(k.w, k.d));
  const x = inset([-k.W, k.W], 0.005 * k.w);
  const y = inset([-k.D, k.D], 0.005 * k.d);
  const z: Range = [0, height];
  k.box("plinth_1", "steel", x, [y[0], y[0] + t], z);
  k.box("plinth_2", "steel", x, [y[1] - t, y[1]], z);
  k.box("plinth_3", "steel", [x[0], x[0] + t], inset(y, t), z);
  k.box("plinth_4", "steel", [x[1] - t, x[1]], inset(y, t), z);
}

/** Triangle under a piece held by the wall behind it. */
export function bracket(k: Kit, i: number, x: Range, height: number): void {
  const low = height - Math.min(320, 0.45 * height);
  k.wedge(`bracket_${i}`, "steel_dark", x, [
    [-k.D, low],
    [part([-k.D, k.D], 0, 0.8)[1], height],
    [-k.D, height],
  ]);
}

/** A shelf needs legs to rest on. */
export const hasShelf = (k: Kit): boolean => k.build.shelf !== false && !k.build.stand;

/** Upstand at the back edge of a worktop. */
export function splashback(k: Kit): void {
  if (k.count("splashback", k.build.splashback ? 1 : 0) === 0) return;
  const t = cap(15, 0.03, k.d);
  k.box("splashback", "steel", [-k.W, k.W], [-k.D, -k.D + t], [k.h, k.h + 100]);
}

/** Bays for a table: a leg every 2.2 m at most. */
export const tableBays = (k: Kit): number => Math.min(3, Math.max(1, Math.ceil(k.w / 2200)));

/** Round bar in front of a face, on two posts. Sticks out at most 38 mm. */
export function bar(
  k: Kit,
  name: string,
  axis: "x" | "z",
  at: number,
  along: Range,
  yFace: number,
  /** Clear height (or width) there is for its thickness. */
  room: number,
): void {
  const out = Math.min(38, 0.12 * k.d, 0.4 * span(along));
  const r = Math.min(0.26 * out, 0.3 * room);
  const y = yFace + out - r;
  k.tube(name, "steel_dark", axis, axis === "x" ? [y, at] : [at, y], along, r);
  [part(along, 0.08, 0.92)[0], part(along, 0.08, 0.92)[1]].forEach((s, i) => {
    const p = axis === "x" ? ([s, at] as const) : ([at, s] as const);
    k.tube(`${name}_post_${i + 1}`, "steel_dark", "y", p, [yFace, y - r], 0.7 * r);
  });
}

export interface FrontOptions {
  readonly x: Range;
  readonly z: Range;
  /** Face of the body the doors sit on; they reach the front of the piece. */
  readonly y: number;
  readonly cols: number;
  readonly rows?: number;
  readonly look?: Look;
  /** side: pull next to the free edge; top: pull along the upper edge; bar: oven rail. */
  readonly pull: "side" | "top" | "bar";
  readonly glass?: boolean;
}

/** Doors over a dark gasket, so the gap between them reads from far away. */
export function doors(k: Kit, o: FrontOptions): void {
  const usual = o.cols * (o.rows ?? 1);
  const asked = k.count("door", usual);
  if (asked === 0) return;
  // Another number of doors keeps the rows only when it fills them.
  const rowsOf = asked % (o.rows ?? 1) === 0 ? (o.rows ?? 1) : 1;
  const cols = asked / rowsOf;
  const depth = k.D - o.y;
  const seal = o.y + 0.15 * depth;
  const face = o.glass ? k.D - 0.1 * depth : k.D;
  k.box("gasket", "rubber", o.x, [o.y, seal], o.z);
  const rows = cells(o.z, rowsOf, 12).reverse();
  let n = 0;
  for (const row of rows) {
    cells(o.x, cols, 12).forEach((col, i) => {
      n++;
      const edge = cap(5, 0.04, Math.min(span(col), span(row)));
      const x = inset(col, edge);
      const z = inset(row, edge);
      k.box(`door_${n}`, o.look ?? "steel", x, [seal, face], z);
      const wx = part(x, 0.17, 0.83);
      const wz = part(z, 0.14, o.pull === "side" ? 0.86 : 0.7);
      k.carriedBy(`door_${n}`, () => {
        if (o.glass) k.box(`window_${n}`, "glass", wx, [face, k.D], wz);
        if (o.pull === "bar") {
          bar(k, `handle_${n}`, "x", part(z, 0, 0.85)[1], part(x, 0.1, 0.9), face, 0.3 * span(z));
          return;
        }
        const out = face + Math.min(32, 0.12 * k.d);
        if (o.pull === "top") {
          const t = cap(22, 0.07, span(z));
          const top = part(z, 0, 0.93)[1];
          k.box(`handle_${n}`, "steel_dark", part(x, 0.2, 0.8), [face, out], [top - t, top]);
          return;
        }
        // Pairs open from the middle, like a wardrobe.
        const t = cap(24, 0.07, span(x));
        const free = i % 2 === 0 ? part(x, 0, 0.95)[1] - t : part(x, 0.05, 1)[0];
        k.box(`handle_${n}`, "steel_dark", [free, free + t], [face, out], part(z, 0.3, 0.75));
      });
    });
  }
}

/** Row of round knobs from a panel to the front of the piece. */
export function knobs(k: Kit, n: number, x: Range, y: number, z: Range): void {
  cells(x, k.count("knob", n)).forEach((cell, i) => {
    const r = Math.min(24, 0.3 * span(z), 0.32 * span(cell));
    k.tube(`knob_${i + 1}`, "rubber", "y", [mid(cell), mid(z)], [y, k.D], r, 0.85 * r);
  });
}

/** Frame around openings in a row: what is inside is really hollow, with no boolean. */
export function frame(
  k: Kit,
  name: string,
  look: Look,
  outer: { readonly x: Range; readonly y: Range },
  open: { readonly x: readonly Range[]; readonly y: Range },
  z: Range,
  backZ: Range = z,
): void {
  k.within(name, () => {
    k.box(`${name}_back`, look, outer.x, [outer.y[0], open.y[0]], backZ);
    k.box(`${name}_front`, look, outer.x, [open.y[1], outer.y[1]], z);
    let from = outer.x[0];
    open.x.forEach((o, i) => {
      k.box(`${name}_${i + 1}`, look, [from, o[0]], open.y, z);
      from = o[1];
    });
    k.box(`${name}_${open.x.length + 1}`, look, [from, outer.x[1]], open.y, z);
  });
}

/**
 * Lower half of a cooking piece: legs, body, control panel with knobs and, when it is tall enough
 * to stand on the floor, an oven or a cupboard. A low one is a countertop model.
 */
export function cookingBase(
  k: Kit,
  o: {
    /** Top of the front. */
    readonly top: number;
    /** Top of the body, lower when there is a well in it. */
    readonly body?: number;
    readonly knobs: number;
    readonly front: "oven" | "cupboard";
    readonly pull?: "bar" | "top";
    readonly doors: number;
  },
): number {
  const low = k.h < 500;
  const foot = low ? cap(40, 0.1, k.h) : cap(130, 0.14, k.h);
  legs(k, foot);
  const y = k.D - cap(55, 0.1, k.d);
  const x: Range = [-k.W, k.W];
  k.box("body", "steel", x, [-k.D, y], [foot, o.body ?? o.top]);
  const panel: Range = [low ? foot : o.top - 0.18 * (o.top - foot), o.top];
  const face = y + 0.5 * (k.D - y);
  k.box("panel", "steel_dark", x, [y, face], panel);
  knobs(k, o.knobs, inset(x, 0.03 * k.w), face, panel);
  if (!low) {
    const oven = o.front === "oven";
    doors(k, {
      x,
      z: [foot, panel[0] - cap(6, 0.01, k.h)],
      y,
      cols: o.doors,
      pull: o.pull ?? (oven ? "bar" : "top"),
      glass: oven,
    });
  }
  return y;
}
