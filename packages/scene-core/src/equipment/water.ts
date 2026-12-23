import { countInLabel } from "@arquiagent/plan-core";

import { knobs } from "./fronts.ts";
import { cap, cells, clamp, inset, mid, modules, part, span, type Kit, type Range } from "./kit.ts";

/** Resin tank with its valve on top, next to the bin for the salt. */
export function waterSoftener(k: Kit): void {
  const { W, D, h } = k;
  const x = -W / 2;
  const r = Math.min(0.23 * k.w, 0.45 * k.d);
  k.tube("foot", "rubber", "z", [x, 0], [0, 0.05 * h], 0.9 * r);
  k.tube("tank", "steel_dark", "z", [x, 0], [0.05 * h, 0.8 * h], r);
  k.carriedBy("tank", () => {
    k.tube("dome", "steel_dark", "z", [x, 0], [0.8 * h, 0.87 * h], r, 0.4 * r);
    k.box("valve", "rubber", [x - 0.6 * r, x + 0.6 * r], [-0.6 * r, 0.6 * r], [0.87 * h, h]);
    k.box("display", "glass", [x - 0.4 * r, x + 0.4 * r], [0.6 * r, 0.75 * r], [0.9 * h, 0.97 * h]);
  });

  const bin: Range = [0.03 * k.w, W];
  const face = D - cap(15, 0.05, k.d);
  k.box("bin", "white_appliance", bin, [-D, face], [0, 0.6 * h]);
  k.carriedBy("bin", () => {
    k.box("panel", "white_appliance", inset(bin, 0.02 * k.w), [face, D], [0.03 * h, 0.57 * h]);
    k.box("lid", "steel_dark", bin, [-D, D], [0.6 * h, 0.64 * h]);
  });
}

const CARTRIDGE_WORDS = "cartucho|etapa|filtro|vaso";

/** Cartridges in a row on a plate. */
export function waterFilter(k: Kit): void {
  const { W, D, h } = k;
  const usual = countInLabel(k.label, CARTRIDGE_WORDS) ?? modules(k.w, 180, 1, 4);
  const count = k.count("cartridge", clamp(usual, 1, 5));
  const back = -D + 0.1 * k.d;
  const front = D - 0.1 * k.d;
  k.box("plate", "steel", [-W, W], [-D, back], [0.3 * h, h]);
  const y = mid([back, front]);
  cells([-W, W], count, 0.02 * k.w).forEach((cell, i) => {
    const x = mid(cell);
    const r = Math.min(0.4 * span(cell), 0.4 * (front - back));
    const n = i + 1;
    k.tube(`cartridge_${n}`, "white_appliance", "z", [x, y], [0.08 * h, 0.72 * h], r);
    k.carriedBy(`cartridge_${n}`, () => {
      k.tube(`tip_${n}`, "rubber", "z", [x, y], [0, 0.08 * h], 0.5 * r, r);
      k.tube(`ring_${n}`, "rubber", "z", [x, y], [0.72 * h, 0.78 * h], 1.1 * r);
      k.box(`head_${n}`, "steel_dark", part(cell, 0.05, 0.95), [back, front], [0.78 * h, h]);
    });
  });
  knobs(k, count, [-W, W], front, [0.8 * h, 0.98 * h]);
}
