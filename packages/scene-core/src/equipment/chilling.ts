import { countInLabel, DOOR_WORDS } from "@arquiagent/plan-core";

import { doors, knobs, legs } from "./fronts.ts";
import { cap, clamp, part, type Kit, type Range } from "./kit.ts";

/** Blast chiller: a cabinet with its controls on top of the door, which tells it from a fridge. */
export function blastChiller(k: Kit): void {
  const { W, D, h } = k;
  const foot = cap(130, 0.1, h);
  legs(k, foot, 25);
  const y = D - cap(65, 0.12, k.d);
  const face = part([y, D], 0, 0.6)[1];
  const top = h - cap(180, 0.16, h);
  const x: Range = [-W, W];
  k.box("body", "steel", x, [-D, y], [foot, h]);
  k.box("panel", "steel_dark", x, [y, face], [top, h]);
  k.carriedBy("panel", () => {
    k.box(
      "display",
      "glass",
      part(x, 0.1, 0.5),
      [face, part([y, D], 0, 0.8)[1]],
      part([top, h], 0.25, 0.75),
    );
  });
  knobs(k, 1, part(x, 0.7, 0.95), face, [top, h]);
  doors(k, {
    x,
    z: [foot, top - cap(6, 0.01, h)],
    y,
    cols: clamp(countInLabel(k.label, DOOR_WORDS) ?? 1, 1, 4),
    pull: "side",
  });
}
