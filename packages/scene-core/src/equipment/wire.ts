import { cap, cells, modules, type Kit, type Range } from "./kit.ts";

interface Rack {
  /** Clear between the side bars. */
  readonly x: Range;
  readonly z: Range;
  /** Bar thickness. */
  readonly t: number;
  /** Clear between posts on the sides. */
  readonly sides: Range;
  readonly wires: number;
}

/** One wire level: a frame of bars and the wires across it, front to back. */
function rack(k: Kit, level: number, { x, z, t, sides, wires }: Rack): void {
  const { W, D } = k;
  k.box(`lip_${level}`, "steel_dark", x, [D - t, D], z);
  k.box(`rail_${level}`, "steel_dark", x, [-D, -D + t], z);
  k.box(`side_${level}_1`, "steel_dark", [-W, -W + t], sides, z);
  k.box(`side_${level}_2`, "steel_dark", [W - t, W], sides, z);
  const share = 0.18;
  cells(x, wires).forEach(([a, b], i) => {
    const half = Math.min(4, (share * (b - a)) / 2);
    const at = (a + b) / 2;
    k.box(`wire_${level}_${i + 1}`, "steel", [at - half, at + half], [-D + t, D - t], z);
  });
}

export function wireWallShelf(k: Kit): void {
  const { W, D, h } = k;
  const tiers = k.count("shelf", modules(h, 350, 1, 3));
  const t = cap(12, 0.05, Math.min(k.w, k.d));
  const thick = cap(15, 0.05, k.w);
  cells([0, h], tiers).forEach((tier, i) => {
    const under = tier[1] - cap(15, 0.1, tier[1] - tier[0]);
    k.within(`shelf_${i + 1}`, () =>
      rack(k, i + 1, {
        x: [-W + t, W - t],
        z: [under, tier[1]],
        t,
        sides: [-D, D],
        wires: tiers === 1 ? 14 : 5,
      }),
    );
    k.carriedBy(`shelf_${i + 1}`, () => {
      for (const [j, x] of [-W + 0.05 * k.w, W - 0.05 * k.w - thick].entries()) {
        k.wedge(
          `bracket_${2 * i + j + 1}`,
          "steel_dark",
          [x, x + thick],
          [
            [-D, tier[0]],
            [D - 0.15 * k.d, under],
            [-D, under],
          ],
        );
      }
    });
  });
}

export function wireShelving(k: Kit): void {
  const { W, D, h } = k;
  const levels = k.count("shelf", modules(h, 450, 3, 4));
  const post = cap(28, 0.05, Math.min(k.w, k.d));
  let n = 0;
  for (const x of [-W, W - post]) {
    for (const y of [-D, D - post]) {
      k.box(`post_${++n}`, "steel_dark", [x, x + post], [y, y + post], [0, h]);
    }
  }
  const t = 0.5 * post;
  const high = cap(25, 0.1, h / Math.max(1, levels));
  for (let level = 0; level < levels; level++) {
    const rise = 0.9 * h - high;
    const z = 0.08 * h + (levels === 1 ? rise / 2 : (level * rise) / (levels - 1));
    k.within(`shelf_${level + 1}`, () =>
      rack(k, level + 1, {
        x: [-W + post, W - post],
        z: [z, z + high],
        t,
        sides: [-D + post, D - post],
        wires: levels >= 4 ? 5 : 8,
      }),
    );
  }
}
