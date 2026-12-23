import { bracket, legs, lowerShelves, splashback, tableBays, tier } from "./fronts.ts";
import { cap, cells, clamp, inset, modules, part, type Kit, type Range } from "./kit.ts";

export function counter(k: Kit): void {
  const { W, D, h } = k;
  const top = h - cap(45, 0.06, h);
  const apron = top - cap(60, 0.08, h);
  const spans = tableBays(k);
  const bays = legs(k, apron, 22, spans);
  if (k.build.stand === "wall") {
    const thick = cap(15, 0.015, k.w);
    for (let i = 1; i < spans; i++) {
      const x = -W + (i * k.w) / spans;
      bracket(k, i + 2, [x - thick / 2, x + thick / 2], apron);
    }
  }
  k.box("top", "counter", [-W, W], [-D, D], [top, h]);
  const side = inset([-W, W], 0.02 * k.w);
  const t = cap(20, 0.04, k.d);
  k.box("apron_front", "steel", side, [D - 2 * t, D - t], [apron, top]);
  k.box("apron_back", "steel", side, [-D + t, -D + 2 * t], [apron, top]);
  splashback(k);
  lowerShelves(k, bays, part([-D, D], 0.04, 0.96), 0.22 * h, apron);
}

export function wallShelf(k: Kit): void {
  const { W, D, h } = k;
  const tiers = k.count("shelf", modules(h, 350, 1, 5));
  const t = cap(25, 0.1, h / tiers);
  const rail = cap(15, 0.05, k.d);
  const n = clamp(Math.ceil(k.w / 1000) + 1, 2, 4);
  const thick = cap(20, 0.05, k.w);
  const lip = cap(12, 0.05, k.d);
  const draw = (tier: Range, i: number): void => {
    const under = tier[1] - 1.8 * t;
    k.box(`shelf_${i + 1}`, "steel", [-W, W], [-D, D - lip], [under, under + t]);
    k.carriedBy(`shelf_${i + 1}`, () => holders(tier, i, under));
  };
  const holders = (tier: Range, i: number, under: number): void => {
    k.box(`lip_${i + 1}`, "steel", [-W, W], [D - lip, D], [under, tier[1]]);
    k.box(`rail_${i + 1}`, "steel_dark", [-W, W], [-D, -D + rail], [tier[0], under]);
    // Triangular brackets under the board.
    for (let j = 0; j < Math.min(n, tiers > 3 ? 2 : n); j++) {
      const x = -W + 0.05 * k.w + (j * (0.9 * k.w - thick)) / (Math.min(n, tiers > 3 ? 2 : n) - 1);
      k.wedge(
        `bracket_${i * 4 + j + 1}`,
        "steel_dark",
        [x, x + thick],
        [
          [-D + rail, tier[0]],
          [part([-D, D], 0, 0.85)[1], under],
          [-D + rail, under],
        ],
      );
    }
  };
  cells([0, h], tiers).forEach(draw);
  if (tiers === 1) k.box("back_lip", "steel", [-W, W], [-D, -D + rail], [h - 0.8 * t, h]);
}

export function shelving(k: Kit): void {
  const { W, D, h } = k;
  const levels = k.count("shelf", modules(h, 420, 3, 5));
  const usual = clamp(Math.ceil(k.w / 1700), 1, 3);
  // Posts come in pairs, back and front, at the ends of every bay.
  const posts = k.count("post", 2 * usual + 2);
  const bays = Math.max(1, Math.ceil(posts / 2) - 1);
  // With many posts on a short piece there is still a shelf between them.
  const post = Math.min(cap(35, 0.05, Math.min(k.w, k.d)), (0.4 * k.w) / bays);
  const gap = (k.w - post) / bays;
  let n = 0;
  for (let i = 0; i <= bays; i++) {
    const x: Range = [-W + i * gap, -W + i * gap + post];
    for (const y of [
      [-D, -D + post],
      [D - post, D],
    ] as const) {
      if (n < posts) k.box(`post_${++n}`, "steel_dark", x, y, [0, h]);
    }
  }
  const t = cap(35, 0.12, h / Math.max(1, levels));
  const across = Array.from({ length: bays }, (_, i): Range => [
    -W + i * gap + post,
    -W + (i + 1) * gap,
  ]);
  for (let level = 0; level < levels; level++) {
    const rise = 0.89 * h - t;
    const z = 0.08 * h + (levels === 1 ? rise / 2 : (level * rise) / (levels - 1));
    tier(k, level + 1, across, [-D, D], [z, z + t]);
  }
}

export function trayTrolley(k: Kit): void {
  const { W, D, h } = k;
  const wheel = Math.min(60, 0.12 * k.d, 0.04 * h);
  const post = cap(30, 0.07, Math.min(k.w, k.d));
  const z0 = 2.2 * wheel;
  let n = 0;
  for (const x of [-W, W - post]) {
    for (const y of [-D, D - post]) {
      n++;
      k.box(`post_${n}`, "steel", [x, x + post], [y, y + post], [z0, h]);
      const cy = y < 0 ? -D + wheel : D - wheel;
      k.tube(`wheel_${n}`, "rubber", "x", [cy, wheel], [x, x + post], wheel);
    }
  }
  const x: Range = [-W + post, W - post];
  k.box("base", "steel", x, [-D, D], [z0, z0 + 0.02 * h]);
  k.box("top", "steel", x, [-D, D], [0.98 * h, h]);
  const levels = k.count("tray", modules(h, 140, 4, 14));
  cells([z0 + 0.05 * h, 0.96 * h], levels).forEach((z, i) =>
    // Every third tray is darker, so that it does not read as a solid block.
    k.box(
      `tray_${i + 1}`,
      i % 3 === 2 ? "steel_dark" : "steel",
      x,
      part([-D, D], 0.03, 0.97),
      part(z, 0, 0.22),
    ),
  );
}

export function mixer(k: Kit): void {
  const { W, D, h } = k;
  const base = 0.1 * h;
  const neck = part([-D, D], 0, 0.32)[1];
  const body = part([-W, W], 0.28, 0.72);
  k.box("base", "white_appliance", [-W, W], [-D, D], [0, base]);
  k.box("column", "white_appliance", body, [-D, neck], [base, 0.72 * h]);
  k.box(
    "head",
    "white_appliance",
    part([-W, W], 0.2, 0.8),
    [-D, part([-D, D], 0, 0.88)[1]],
    [0.72 * h, h],
  );
  const r = Math.min(0.46 * k.w, 0.31 * k.d);
  const y = neck + (D - neck) / 2;
  const bottom = base + 0.12 * h;
  const rim = 0.5 * h;
  k.within("bowl_1", () =>
    k.tube("bowl_foot", "steel_dark", "z", [0, y], [base, bottom], 0.45 * r),
  );
  k.tube("bowl_1", "steel", "z", [0, y], [bottom, rim], 0.65 * r, r);
  k.tube("dough", "counter", "z", [0, y], [rim, rim + 0.012 * h], 0.9 * r);
  k.tube("hook", "steel_dark", "z", [0, y], [rim + 0.012 * h, 0.67 * h], 0.1 * r);
  k.tube("hub", "steel_dark", "z", [0, y], [0.67 * h, 0.72 * h], 0.35 * r);
  const front = part([-D, D], 0, 0.88)[1];
  k.tube("knob_1", "rubber", "y", [0, 0.86 * h], [front, D], Math.min(0.12 * k.w, 0.07 * h));
}

export function bin(k: Kit): void {
  const { W, D, h } = k;
  const wheel = Math.min(0.09 * h, 0.12 * k.d, 90);
  const rim = 0.88 * h;
  const lid = 0.93 * h;
  const thick = 0.12 * k.w;
  const foot = 0.06 * h;
  const y = part([-D, D], 0.05, 0.95);
  // Wheels at the back, outside of the tapered body.
  k.tube("wheel_1", "rubber", "x", [-D + wheel, wheel], [-W, -W + thick], wheel);
  k.tube("wheel_2", "rubber", "x", [-D + wheel, wheel], [W - thick, W], wheel);
  k.wedge("body", "steel_dark", part([-W, W], 0.12, 0.88), [
    [part(y, 0.12, 1)[0], foot],
    [part(y, 0, 0.88)[1], foot],
    [y[1], rim],
    [y[0], rim],
  ]);
  k.box("base", "rubber", part([-W, W], 0.2, 0.8), part(y, 0.2, 0.8), [0, foot]);
  k.box("rim", "rubber", [-W, W], [-D, D], [rim, lid]);
  k.wedge("lid", "steel_dark", part([-W, W], 0.02, 0.98), [
    [part([-D, D], 0.02, 1)[0], lid],
    [part([-D, D], 0, 0.98)[1], lid],
    [part([-D, D], 0, 0.8)[1], h],
    [part([-D, D], 0.1, 1)[0], h],
  ]);
  k.box(
    "handle_1",
    "rubber",
    part([-W, W], 0.3, 0.7),
    [D, D + Math.min(25, 0.06 * k.d)],
    [part([rim, lid], 0, 0.2)[1], part([rim, lid], 0, 0.8)[1]],
  );
}
