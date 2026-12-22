import { cap, cells, inset, mid, part, span, type Kit, type Look, type Range } from "./kit.ts";

/** Round legs, four plus two for each extra bay. Returns the clear x between them, bay by bay. */
export function legs(k: Kit, height: number, radius = 20, bays = 1): Range[] {
  const r = Math.min(radius, 0.06 * k.w, 0.06 * k.d);
  const off = cap(15, 0.03, Math.min(k.w, k.d)) + r;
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
  const depth = k.D - o.y;
  const seal = o.y + 0.15 * depth;
  const face = o.glass ? k.D - 0.1 * depth : k.D;
  k.box("gasket", "rubber", o.x, [o.y, seal], o.z);
  const rows = cells(o.z, o.rows ?? 1, 12).reverse();
  let n = 0;
  for (const row of rows) {
    cells(o.x, o.cols, 12).forEach((col, i) => {
      n++;
      const edge = cap(5, 0.04, Math.min(span(col), span(row)));
      const x = inset(col, edge);
      const z = inset(row, edge);
      k.box(`door_${n}`, o.look ?? "steel", x, [seal, face], z);
      const wx = part(x, 0.17, 0.83);
      const wz = part(z, 0.14, o.pull === "side" ? 0.86 : 0.7);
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
  }
}

/** Row of round knobs from a panel to the front of the piece. */
export function knobs(k: Kit, n: number, x: Range, y: number, z: Range): void {
  cells(x, n).forEach((cell, i) => {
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
  k.box(`${name}_back`, look, outer.x, [outer.y[0], open.y[0]], backZ);
  k.box(`${name}_front`, look, outer.x, [open.y[1], outer.y[1]], z);
  let from = outer.x[0];
  open.x.forEach((o, i) => {
    k.box(`${name}_${i + 1}`, look, [from, o[0]], open.y, z);
    from = o[1];
  });
  k.box(`${name}_${open.x.length + 1}`, look, [from, outer.x[1]], open.y, z);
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
