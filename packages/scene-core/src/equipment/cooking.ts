import { BOWL_WORDS, BURNER_WORDS, countInLabel } from "@arquiagent/plan-core";
import { bar, cookingBase, doors, frame, knobs, legs, tier } from "./fronts.ts";
import { cap, cells, clamp, inset, mid, modules, part, span, type Kit, type Range } from "./kit.ts";

export function range(k: Kit): void {
  const { W, D, h } = k;
  const byWidth = modules(k.w, 400, 1, 5) * (k.d >= 550 ? 2 : 1);
  const n = k.count("burner", clamp(countInLabel(k.label, BURNER_WORDS) ?? byWidth, 1, 10));
  const rows = n >= 3 || (n === 2 && k.d > k.w) ? 2 : 1;
  const cols = Math.ceil(n / rows);

  const top = h - cap(60, 0.08, h);
  cookingBase(k, {
    top,
    knobs: n,
    front: "oven",
    doors: k.w > 1150 ? 2 : 1,
    // A plain pull on the biggest ones, to stay within the parts a piece may have.
    pull: n > 8 ? "top" : "bar",
  });
  const plate = top + 0.35 * (h - top);
  k.box("cooktop", "steel_dark", [-W, W], [-D, D], [top, plate]);
  const inner = inset([-D, D], 0.05 * k.d);
  let burner = 0;
  const columns = cells(inset([-W, W], 0.02 * k.w), cols);
  columns.forEach((col, i) => {
    const inThisColumn = Math.min(rows, n - i * rows);
    for (const cell of cells(inner, inThisColumn)) {
      const r = Math.min(80, 0.3 * span(col), 0.32 * span(cell));
      const z: Range = [plate, plate + 0.55 * (h - plate)];
      k.tube(`burner_${++burner}`, "burner", "z", [mid(col), mid(cell)], z, r, 0.8 * r);
    }
  });
  // Cast iron rails between the columns and at both ends, a little higher than the burners.
  if (columns.length === 0) return;
  const t = cap(35, 0.1, span(columns[0]!));
  [...columns.map((c) => c[0] + t / 2), W - 0.02 * k.w - t / 2].forEach((x, i) =>
    k.box(`grate_${i + 1}`, "rubber", [x - t / 2, x + t / 2], inner, [plate, h]),
  );
}

export function griddle(k: Kit): void {
  const { W, D, h } = k;
  const n = modules(k.w, 400, 1, 6);
  const top = h - cap(110, 0.16, h);
  cookingBase(k, { top, knobs: n, front: "cupboard", doors: modules(k.w, 500, 1, 4) });
  const plate = top + 0.3 * (h - top);
  const t = cap(15, 0.03, Math.min(k.w, k.d));
  const gutter = D - cap(70, 0.12, k.d);
  k.box("plate", "steel_dark", [-W, W], [-D, gutter], [top, plate]);
  k.box("gutter", "rubber", [-W, W], [gutter, D - t], [top, top + 0.1 * (h - top)]);
  k.box("lip", "steel", [-W, W], [D - t, D], [top, plate]);
  k.box("guard_back", "steel", [-W, W], [-D, -D + t], [plate, h]);
  k.wedge("guard_left", "steel", [-W, -W + t], guard(k, t, plate, gutter));
  k.wedge("guard_right", "steel", [W - t, W], guard(k, t, plate, gutter));
}

/** Side guard, tall at the back and low at the front. */
const guard = (k: Kit, t: number, z: number, front: number): [number, number][] => [
  [-k.D + t, z],
  [front, z],
  [front, z + 0.35 * (k.h - z)],
  [-k.D + t, k.h],
];

export function grill(k: Kit): void {
  const { W, D, h } = k;
  const top = h - cap(90, 0.12, h);
  cookingBase(k, {
    top,
    knobs: modules(k.w, 400, 1, 5),
    front: "cupboard",
    doors: modules(k.w, 600, 1, 3),
  });
  const t = cap(30, 0.06, Math.min(k.w, k.d));
  const open = { x: [inset([-W, W], t)], y: inset([-D, D], t) };
  const bed = top + 0.2 * (h - top);
  frame(k, "rim", "steel", { x: [-W, W], y: [-D, D] }, open, [top, h]);
  k.box("embers", "burner", open.x[0]!, open.y, [top, bed]);
  cells(open.x[0]!, k.count("bar", modules(k.w, 75, 5, 14))).forEach((cell, i) => {
    const bars = part(cell, 0.28, 0.72);
    k.box(`bar_${i + 1}`, "rubber", bars, open.y, [h - 0.4 * (h - top), h - 0.1 * (h - top)]);
  });
}

export function fryer(k: Kit): void {
  const { W, D, h } = k;
  const n = k.count(
    "oil",
    clamp(countInLabel(k.label, BOWL_WORDS) ?? modules(k.w, 400, 1, 4), 1, 4),
  );
  const rim = h - cap(70, 0.08, h);
  const well = rim - cap(160, 0.2, h);
  const y = cookingBase(k, { top: rim, body: well, knobs: n, front: "cupboard", doors: n });
  const open = {
    x: cells([-W, W], n).map((c) => part(c, 0.14, 0.86)),
    y: part([-D, y], 0.2, 0.9),
  };
  frame(k, "rim", "steel", { x: [-W, W], y: [-D, y] }, open, [well, rim]);
  k.box("back_guard", "steel", [-W, W], [-D, part([-D, y], 0, 0.08)[1]], [rim, h]);
  open.x.forEach((x, i) => {
    const oil = part([well, rim], 0, 0.45)[1];
    const basket = part(x, 0.2, 0.8);
    k.box(`oil_${i + 1}`, "burner", x, open.y, [well, oil]);
    k.box(`basket_${i + 1}`, "steel_dark", basket, part(open.y, 0.12, 0.64), [
      oil,
      part([oil, rim], 0, 0.85)[1],
    ]);
    // The basket's own handle: over the rim, towards the cook.
    const t = Math.min(14, 0.12 * span(basket));
    const z: Range = [rim, rim + 0.4 * (h - rim)];
    k.carriedBy(`basket_${i + 1}`, () =>
      k.box(`grip_${i + 1}`, "rubber", [mid(x) - t, mid(x) + t], [part(open.y, 0, 0.6)[1], D], z),
    );
  });
}

export function combiOven(k: Kit): void {
  const { W, D, h } = k;
  const stand = h > 1200 ? 0.4 * h : cap(60, 0.08, h);
  const [inner] = legs(k, stand, 22);
  // Without legs there is nothing to hang the shelves between.
  const usual = inner && h > 1200 ? 3 : 0;
  const n = k.count("shelf", usual);
  for (let i = 0; i < n; i++) {
    const z = (n === usual ? 0.2 + 0.25 * i : (0.9 * (i + 0.5)) / n) * stand;
    const thick = Math.min(0.03, 0.4 / n) * stand;
    tier(k, i + 1, [inner ?? inset([-W, W], 0.04 * k.w)], [-D, D], [z, z + thick]);
  }
  const y = D - cap(60, 0.1, k.d);
  const split = part([-W, W], 0, 0.74)[1];
  const vent = h - cap(50, 0.05, h);
  k.box("body", "steel", [-W, W], [-D, y], [stand, vent]);
  k.box("vent", "steel_dark", part([-W, W], 0.1, 0.4), part([-D, y], 0.1, 0.4), [vent, h]);
  doors(k, { x: [-W, split], z: [stand, vent], y, cols: 1, pull: "side", glass: true });
  controls(k, [split + cap(6, 0.01, k.w), W], [stand, vent], y, 1);
}

/** Upright control column: screen above, knobs below. */
function controls(k: Kit, x: Range, z: Range, y: number, n: number): void {
  const face = y + 0.6 * (k.D - y);
  k.box("panel", "steel", x, [y, face], z);
  k.box(
    "screen",
    "glass",
    part(x, 0.15, 0.85),
    [face, part([face, k.D], 0, 0.3)[1]],
    part(z, 0.6, 0.85),
  );
  cells(part(z, 0.12, 0.5), k.count("knob", n)).forEach((cell, i) => {
    const r = Math.min(30, 0.28 * span(x), 0.32 * span(cell));
    k.tube(`knob_${i + 1}`, "rubber", "y", [mid(x), mid(cell)], [face, k.D], r, 0.85 * r);
  });
}

export function convectionOven(k: Kit): void {
  const { W, D, h } = k;
  const foot = h > 1000 ? cap(250, 0.18, h) : cap(50, 0.08, h);
  legs(k, foot, 24);
  const y = D - cap(60, 0.1, k.d);
  const decks = clamp(Math.floor((h - foot) / 480), 1, 3);
  const split = part([-W, W], 0, 0.8)[1];
  k.box("body", "steel", [-W, W], [-D, y], [foot, h]);
  doors(k, { x: [-W, split], z: [foot, h], y, cols: 1, rows: decks, pull: "bar", glass: true });
  controls(k, [split + cap(6, 0.01, k.w), W], [foot, h], y, 2 * decks);
}

export function salamander(k: Kit): void {
  const { W, D, h } = k;
  const t = cap(35, 0.09, Math.min(k.w, k.d, h));
  const head = h - 0.3 * h;
  k.box("base", "steel", [-W, W], [-D, D], [0, t]);
  k.box("back", "steel_dark", [-W, W], [-D, -D + t], [t, head]);
  k.box("side_left", "steel", [-W, -W + t], [-D + t, D], [t, head]);
  k.box("side_right", "steel", [W - t, W], [-D + t, D], [t, head]);
  const face = D - cap(25, 0.06, k.d);
  k.box("head", "steel", [-W, W], [-D, face], [head, h]);
  knobs(k, modules(k.w, 300, 2, 4), part([-W, W], 0.45, 0.98), face, [head, h]);
  const inside = inset([-W, W], 1.5 * t);
  cells(inside, k.count("element", modules(k.w, 300, 2, 4)), 0.5 * t).forEach((x, i) => {
    const y = part([-D + t, D], 0.1, 0.9);
    k.box(`element_${i + 1}`, "burner", x, y, [part([t, head], 0, 0.88)[1], head]);
  });
  const rack: Range = part([t, head], 0.38, 0.44);
  k.box("rack", "steel_dark", inset([-W, W], 1.2 * t), [-D + 1.2 * t, D - 0.2 * t], rack);
  k.carriedBy("rack", () =>
    bar(k, "handle_1", "x", mid(rack), part([-W, W], 0.3, 0.7), D - 0.2 * t, span(rack)),
  );
}

export function bainMarie(k: Kit): void {
  const { W, D, h } = k;
  const n = k.count(
    "pan",
    clamp(countInLabel(k.label, BOWL_WORDS) ?? modules(k.w, 360, 2, 6), 1, 8),
  );
  const well = h - cap(150, 0.2, h);
  const y = cookingBase(k, {
    top: h,
    body: well,
    knobs: modules(k.w, 600, 1, 3),
    front: "cupboard",
    doors: modules(k.w, 600, 1, 4),
  });
  const open = {
    x: cells(inset([-W, W], 0.04 * k.w), n).map((c) => part(c, 0.05, 0.95)),
    y: part([-D, y], 0.1, 0.9),
  };
  frame(k, "rim", "steel", { x: [-W, W], y: [-D, y] }, open, [well, h]);
  open.x.forEach((x, i) =>
    k.box(`pan_${i + 1}`, i % 2 === 0 ? "steel_dark" : "counter", x, open.y, [
      well,
      part([well, h], 0, i % 2 === 0 ? 0.35 : 0.7)[1],
    ]),
  );
}

export function hood(k: Kit): void {
  const { W, D, h } = k;
  const island = k.mount === "ceiling";
  const t = cap(20, 0.05, Math.min(k.w, k.d));
  const skirt = 0.36 * h;
  const roof = 0.78 * h;
  const y: Range = [-D + t, D - t];
  k.box("skirt_back", "steel", [-W, W], [-D, -D + t], [0, skirt]);
  k.box("skirt_front", "steel", [-W, W], [D - t, D], [0, skirt]);
  k.box("skirt_left", "steel", [-W, -W + t], y, [0, skirt]);
  k.box("skirt_right", "steel", [W - t, W], y, [0, skirt]);
  // On a wall it slopes to the front only; over an island, to both sides.
  const crown: Range = island ? part([-D, D], 0.28, 0.72) : part([-D, D], 0, 0.5);
  k.wedge(
    "hood",
    "steel",
    [-W, W],
    [
      [-D, skirt],
      [D, skirt],
      [crown[1], roof],
      [crown[0], roof],
    ],
  );
  const duct = Math.min(200, 0.2 * k.w, 0.42 * span(crown));
  k.tube("duct", "steel_dark", "z", [0, mid(crown)], [roof, h], duct);
  // Grease filters, tilted inside the skirt.
  const x = inset([-W, W], 2 * t);
  const banks: [Range, "up" | "down"][] = island
    ? [
        [part(y, 0.04, 0.48), "down"],
        [part(y, 0.52, 0.96), "up"],
      ]
    : [[part(y, 0.06, 0.94), "up"]];
  const usual = modules(k.w, 500, 1, 6);
  const filters = k.count("filter", usual * banks.length);
  let n = 0;
  for (const [i, [[a, b], way]] of banks.entries()) {
    // Another number is shared between the banks, and the back one takes the odd one.
    const cols = i === 0 ? Math.ceil(filters / banks.length) : Math.floor(filters / banks.length);
    const low = 0.12 * skirt;
    const high = 0.78 * skirt;
    const [za, zb] = way === "up" ? [low, high] : [high, low];
    const thick = 0.12 * skirt;
    for (const col of cells(x, cols, 25)) {
      k.wedge(`filter_${++n}`, "steel_dark", col, [
        [a, za],
        [b, zb],
        [b, zb + thick],
        [a, za + thick],
      ]);
    }
  }
}
