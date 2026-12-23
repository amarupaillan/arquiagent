import { BOWL_WORDS, countInLabel } from "@arquiagent/plan-core";
import { bar, doors, frame, knobs, legs, lowerShelves, splashback, tableBays } from "./fronts.ts";
import { cap, cells, clamp, inset, mid, modules, part, span, type Kit, type Range } from "./kit.ts";

/**
 * Hollow bowl hanging under an opening, walls outside of it. `ledge` is a step at the back, at
 * height `ledgeZ`, where the faucet stands.
 */
function bowl(
  k: Kit,
  i: number,
  o: { x: Range; y: Range; z: Range; t: number; ledge: number; ledgeZ: number },
): void {
  const { x, y, z, t } = o;
  const name = `bowl_${i}`;
  k.box(name, "steel_dark", [x[0] - t, x[1] + t], [y[0] - t, y[1] + t], [z[0] - t, z[0]]);
  k.box(`${name}_left`, "steel", [x[0] - t, x[0]], [y[0], y[1] + t], z);
  k.box(`${name}_right`, "steel", [x[1], x[1] + t], [y[0], y[1] + t], z);
  k.box(`${name}_front`, "steel", x, [y[1], y[1] + t], z);
  k.box(`${name}_back`, "steel", x, [y[0] - t, y[0] + o.ledge], [z[0], o.ledgeZ]);
}

/** Pillar, spout towards the front and nozzle. Nothing goes over `z[1]`. */
function faucet(k: Kit, i: number, x: number, y: Range, z: Range, r: number): void {
  const spout = z[1] - r;
  const under = spout - r;
  k.tube(`faucet_${i}`, "white_appliance", "z", [x, y[0]], [z[0], under], r);
  k.tube(`faucet_${i}_spout`, "white_appliance", "y", [x, spout], [y[0] - r, y[1] + r], r);
  k.tube(
    `faucet_${i}_nozzle`,
    "white_appliance",
    "z",
    [x, y[1]],
    [part([z[0], under], 0.6, 1)[0], under],
    r,
  );
}

/**
 * The worktop is at the height of the piece, so it lines up with its neighbours. The faucet has to
 * fit under that height: it stands on a ledge inside the bowl.
 */
export function sink(k: Kit): void {
  const { W, D, h } = k;
  const byWidth = k.w < 1000 ? 1 : k.w < 2400 ? 2 : 3;
  const n = k.count("bowl", clamp(countInLabel(k.label, BOWL_WORDS) ?? byWidth, 1, 4));
  const top = h - cap(45, 0.06, h);
  const deep = h - cap(330, 0.4, h);
  const t = cap(8, 0.015, Math.min(k.w, k.d, h));
  // Bowls to the left; whatever is left over is the drainboard.
  const bowls = Math.min(0.94 * k.w, n * Math.max(620, 0.8 * k.d));
  const rest = k.w - bowls;
  const start = rest < 0.25 * k.w ? -W + rest / 2 : -W + 0.03 * k.w;
  const open = {
    x: cells([start, start + bowls], n).map((c) => part(c, 0.07, 0.93)),
    y: part([-D, D], 0.12, 0.88),
  };
  const ledgeZ = h - 0.62 * (h - deep);
  frame(k, "top", "counter", { x: [-W, W], y: [-D, D] }, open, [top, h], [ledgeZ, h]);
  // Slim legs, to stay clear of the bowls; an apron joins the front ones.
  const slim = cap(20, 0.035, Math.min(k.w, k.d));
  const bays = legs(k, ledgeZ, slim, n > 3 ? 1 : tableBays(k));
  k.box("apron", "steel", inset([-W, W], 0.015 * k.w), part([-D, D], 0.92, 0.98), [ledgeZ, top]);
  const ledge = 0.16 * span(open.y);
  open.x.forEach((x, i) => {
    bowl(k, i + 1, { x, y: open.y, z: [deep, top], t, ledge, ledgeZ });
  });
  // One faucet per bowl, or one for every two when there are more; dealt out if another number is asked.
  const usual = n > 2 ? Math.ceil(n / 2) : n;
  const faucets = n === 0 ? 0 : k.count("faucet", usual);
  for (let i = 0; i < faucets; i++) {
    const at = faucets === usual ? i * (n > 2 ? 2 : 1) + 0.5 : ((i + 0.5) * n) / faucets;
    const x = open.x[Math.floor(at)]!;
    const r = Math.min(16, 0.35 * ledge, 0.05 * span(x), 0.1 * (h - ledgeZ));
    const y = open.y[0] + ledge / 2;
    const place = faucets === usual ? mid(x) : part(x, 0, clamp(at % 1, 0.1, 0.9))[1];
    faucet(k, i + 1, place, [y, part(open.y, 0, 0.55)[1]], [ledgeZ, h], r);
  }
  splashback(k);
  lowerShelves(k, bays, [-D, D], 0.2 * deep, deep - t);
}

export function handSink(k: Kit): void {
  const { W, D, h } = k;
  const t = cap(18, 0.05, Math.min(k.w, k.d, h));
  // Tall ones stand on a column; the others hang from the wall.
  const column = h > 650;
  const rim = column ? h - cap(300, 0.3, h) : 0.5 * h;
  const low = rim - cap(190, 0.7, rim);
  const y0 = -D + t;
  k.box("splash", "steel", [-W, W], [-D, y0], [low, h]);
  k.box("bowl_1", "steel_dark", [-W, W], [y0, D], [low, low + t]);
  const z: Range = [low + t, rim];
  k.box("bowl_1_left", "steel", [-W, -W + t], [y0, D], z);
  k.box("bowl_1_right", "steel", [W - t, W], [y0, D], z);
  k.box("bowl_1_front", "steel", [-W + t, W - t], [D - t, D], z);
  if (k.build.stand === "base") {
    k.box("column", "steel", part([-W, W], 0.05, 0.95), part([-D, D], 0.02, 0.95), [0, low]);
  } else if (column && k.build.stand !== "wall") {
    k.box("column", "steel", part([-W, W], 0.3, 0.7), part([-D, D], 0.1, 0.6), [0, low]);
  }
  const r = Math.min(13, 0.05 * k.w, 0.05 * k.d, 0.08 * (h - rim));
  const at = part([rim, h], 0, 0.62)[1];
  const tip = part([-D, D], 0, 0.52)[1];
  k.tube("faucet_1", "white_appliance", "y", [0, at], [y0, tip + r], r);
  k.tube(
    "faucet_1_nozzle",
    "white_appliance",
    "z",
    [0, tip],
    [part([rim, at], 0, 0.45)[1], at - r],
    r,
  );
  [-0.22, 0.22].forEach((share, i) =>
    k.tube(
      `tap_${i + 1}`,
      "rubber",
      "y",
      [share * k.w, at],
      [y0, y0 + Math.min(45, 0.12 * k.d)],
      1.5 * r,
    ),
  );
}

export function dishwasher(k: Kit): void {
  const { W, D, h } = k;
  const foot = cap(120, 0.09, h);
  legs(k, foot, 22);
  const y = D - cap(55, 0.09, k.d);
  if (h < 1100) {
    // Under-counter model: one drop-down door.
    const head = 0.86 * h;
    k.box("body", "steel", [-W, W], [-D, y], [foot, h]);
    const face = part([y, D], 0, 0.5)[1];
    k.box("panel", "steel_dark", [-W, W], [y, face], [head, h]);
    knobs(k, 3, part([-W, W], 0.55, 0.95), face, [head, h]);
    doors(k, { x: [-W, W], z: [foot, head - 0.008 * h], y, cols: 1, pull: "bar" });
    return;
  }
  const table = 0.52 * h;
  const deck = cap(40, 0.03, h);
  k.box("body", "steel", [-W, W], [-D, y], [foot, table]);
  k.box("table", "counter", [-W, W], [-D, D], [table, table + deck]);
  k.box(
    "panel",
    "steel_dark",
    part([-W, W], 0.08, 0.92),
    [y, part([y, D], 0, 0.4)[1]],
    [part([foot, table], 0, 0.62)[1], part([foot, table], 0, 0.9)[1]],
  );
  knobs(k, 3, part([-W, W], 0.5, 0.9), part([y, D], 0, 0.4)[1], part([foot, table], 0.62, 0.9));
  // The hood that lifts: narrower than the table, on a dark seam, with its rail in front.
  const x = inset([-W, W], 0.05 * k.w);
  const z0 = table + deck;
  const front = part([-D, D], 0, 0.93)[1];
  k.box("seam", "rubber", inset(x, 0.01 * k.w), part([-D, front], 0.02, 0.98), [z0, z0 + 0.01 * h]);
  k.box("hood", "white_appliance", x, [-D, front], [z0 + 0.01 * h, 0.93 * h]);
  k.box("vent", "steel_dark", part(x, 0.25, 0.75), part([-D, front], 0.05, 0.5), [0.93 * h, h]);
  bar(k, "handle_1", "x", part([z0, h], 0, 0.25)[1], part(x, 0.08, 0.92), front, 0.1 * h);
  const rack = part([z0, 0.93 * h], 0.62, 0.8);
  cells(part(x, 0.35, 0.65), modules(k.w, 600, 1, 3), 20).forEach((c, i) =>
    k.box(`badge_${i + 1}`, "steel_dark", c, [front, part([front, D], 0, 0.1)[1]], rack),
  );
}
