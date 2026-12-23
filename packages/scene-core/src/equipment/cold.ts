import { countInLabel, DOOR_WORDS, plain } from "@arquiagent/plan-core";
import { bar, doors, legs } from "./fronts.ts";
import {
  cap,
  cells,
  clamp,
  inset,
  mid,
  modules,
  part,
  type Kit,
  type Look,
  type Range,
} from "./kit.ts";

const doorCount = (k: Kit, module: number): number =>
  k.count("door", clamp(countInLabel(k.label, DOOR_WORDS) ?? modules(k.w, module, 1, 6), 1, 8));

function cabinet(k: Kit, o: { cols: number; rows: number; look: Look; glass: boolean }): void {
  const { W, D, h } = k;
  const foot = cap(130, 0.08, h);
  legs(k, foot, 25);
  const y = D - cap(65, 0.12, k.d);
  const head = h - 0.11 * h;
  k.box("body", o.look, [-W, W], [-D, y], [foot, h]);
  // Machine compartment above the doors.
  k.box("grille", "steel_dark", [-W, W], [y, part([y, D], 0, 0.5)[1]], [head, h]);
  cells(part([head, h], 0.2, 0.8), k.count("slat", 2), 20).forEach((z, i) =>
    k.box(`slat_${i + 1}`, o.look, inset([-W, W], 0.05 * k.w), [part([y, D], 0, 0.5)[1], D], z),
  );
  const z: Range = [foot, head - cap(6, 0.01, h)];
  doors(k, {
    x: [-W, W],
    z,
    y,
    cols: o.cols,
    rows: o.rows,
    look: o.look,
    pull: "side",
    glass: o.glass,
  });
}

export function refrigerator(k: Kit): void {
  const n = doorCount(k, 700);
  // Four doors on a two-door width are half doors, one over the other.
  const rows = n % 2 === 0 && n > 2 && k.w / n < 450 ? 2 : 1;
  const glass = /\b(vidrios?|visi ?coolers?|exhibidor)/.test(plain(k.label));
  cabinet(k, { cols: n / rows, rows, look: "steel", glass });
}

/** A freezer you open from above. */
export const isChest = (label: string): boolean =>
  /\b(horizontal(es)?|tapas?|baul|cofre|islas?)\b/.test(plain(label));

export function freezer(k: Kit): void {
  if (!isChest(k.label) && k.h > 1000) {
    const n = doorCount(k, 700);
    // Half doors tell it apart from the refrigerator.
    if (n > 1 && n % 2 === 0) {
      cabinet(k, { cols: n / 2, rows: 2, look: "white_appliance", glass: false });
    } else cabinet(k, { cols: n, rows: n > 1 ? 1 : 2, look: "white_appliance", glass: false });
    return;
  }
  const { W, D, h } = k;
  const foot = cap(50, 0.06, h);
  const lid = h - cap(70, 0.09, h);
  legs(k, foot, 25);
  k.box("body", "white_appliance", [-W, W], [-D, D], [foot, lid - 0.1 * (h - lid)]);
  k.box("gasket", "rubber", inset([-W, W], 0.01 * k.w), inset([-D, D], 0.01 * k.d), [
    lid - 0.1 * (h - lid),
    lid,
  ]);
  cells([-W, W], k.count("lid", modules(k.w, 800, 1, 4)), 10).forEach((x, i) => {
    k.box(`lid_${i + 1}`, "white_appliance", x, [-D, D], [lid, h]);
    k.carriedBy(`lid_${i + 1}`, () =>
      bar(k, `handle_${i + 1}`, "x", mid([lid, h]), part(x, 0.3, 0.7), D, h - lid),
    );
  });
}

export function refrigeratedCounter(k: Kit): void {
  const { W, D, h } = k;
  const foot = cap(130, 0.14, h);
  const top = h - cap(45, 0.06, h);
  legs(k, foot);
  const y = D - cap(60, 0.1, k.d);
  k.box("body", "steel", [-W, W], [-D, y], [foot, top]);
  k.box("top", "counter", [-W, W], [-D, D], [top, h]);
  const z: Range = [foot, top - cap(6, 0.01, h)];
  // Machine compartment at one end.
  const split = part([-W, W], 0, clamp(320 / k.w, 0.12, 0.3))[1];
  const face = part([y, D], 0, 0.5)[1];
  k.box("grille", "steel_dark", [-W, split], [y, face], z);
  cells(part(z, 0.12, 0.88), k.count("slat", 5), 30).forEach((slat, i) =>
    k.box(`slat_${i + 1}`, "steel", part([-W, split], 0.1, 0.9), [face, D], slat),
  );
  doors(k, {
    x: [split + cap(6, 0.01, k.w), W],
    z,
    y,
    cols: doorCount(k, 600),
    pull: "side",
  });
}

export function displayCase(k: Kit): void {
  const { W, D, h } = k;
  const t = cap(20, 0.04, Math.min(k.w, k.d));
  const base = 0.38 * h;
  const roof = h - cap(50, 0.05, h);
  const kick = 0.18 * base;
  k.box("plinth", "steel_dark", inset([-W, W], t), inset([-D, D], t), [0, kick]);
  k.box("body", "steel", [-W, W], [-D, D], [kick, base]);
  const crown = part([-D, D], 0, 0.72)[1];
  // Leaning front glass between two glass sides.
  k.wedge(
    "glass_front",
    "glass",
    [-W, W],
    [
      [D - t, base],
      [D, base],
      [crown, roof],
      [crown - t, roof],
    ],
  );
  const side: [number, number][] = [
    [-D + t, base],
    [D - 1.2 * t, base],
    [crown - 1.2 * t, roof],
    [-D + t, roof],
  ];
  k.wedge("glass_left", "glass", [-W, -W + 0.5 * t], side);
  k.wedge("glass_right", "glass", [W - 0.5 * t, W], side);
  k.box("back", "steel_dark", [-W, W], [-D, -D + t], [base, roof]);
  k.box("top", "steel", [-W, W], [-D, crown], [roof, h]);
  const x = inset([-W, W], t);
  k.box("tray", "counter", x, [-D + 2 * t, part([-D, D], 0, 0.85)[1]], [base, base + 0.02 * h]);
  const n = k.count("shelf", 2);
  Array.from({ length: n }, (_, i) => {
    const share = n === 2 ? [0.38, 0.7][i]! : 0.06 + (0.86 * (i + 0.8)) / (n + 0.6);
    const z = part([base, roof], share, share + Math.min(0.03, 0.4 / n));
    const front = part([D, crown], 0, share + 0.03)[1] - 3 * t;
    k.box(`shelf_${i + 1}`, "steel", x, [-D + 2 * t, front], z);
  });
}

export function iceMachine(k: Kit): void {
  const { W, D, h } = k;
  const foot = cap(120, 0.09, h);
  legs(k, foot, 25);
  const waist = 0.56 * h;
  const neck = 0.4 * h;
  const y = D - cap(60, 0.1, k.d);
  const step = part([-D, D], 0, 0.72)[1];
  k.box("bin", "steel", [-W, W], [-D, D], [foot, neck]);
  k.within("bin", () => k.box("bin_back", "steel", [-W, W], [-D, step], [neck, waist]));
  // Slanted hatch where the ice is taken out.
  k.wedge("door_1", "rubber", inset([-W, W], 0.04 * k.w), [
    [step, neck],
    [D, neck],
    [step, waist],
  ]);
  k.carriedBy("door_1", () =>
    k.box(
      "handle_1",
      "steel",
      part([-W, W], 0.3, 0.7),
      [D, D + Math.min(28, 0.1 * k.d)],
      [neck - 0.06 * h, neck - 0.04 * h],
    ),
  );
  const gap = 0.012 * h;
  k.box(
    "seam",
    "rubber",
    inset([-W, W], 0.02 * k.w),
    [-D, step - 0.02 * k.d],
    [waist, waist + gap],
  );
  const headFront = Math.min(y, part([-D, D], 0, 0.86)[1]);
  const head: Range = [waist + gap, h];
  k.box("head", "white_appliance", [-W, W], [-D, headFront], head);
  const face = headFront + 0.3 * (D - headFront);
  k.box(
    "grille",
    "steel_dark",
    part([-W, W], 0.12, 0.88),
    [headFront, face],
    part(head, 0.15, 0.6),
  );
  cells(part(head, 0.18, 0.57), k.count("slat", 5), 25).forEach((z, i) =>
    k.box(
      `slat_${i + 1}`,
      "white_appliance",
      part([-W, W], 0.15, 0.85),
      [face, face + 0.3 * (D - face)],
      z,
    ),
  );
}
