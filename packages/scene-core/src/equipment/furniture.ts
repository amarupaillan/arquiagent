/**
 * Chairs, tables and plants of a dining room. A plan brings hundreds, so each is a handful of flat
 * solids: no rounds, which take some 400 triangles each.
 */
import { plain } from "@arquiagent/plan-core";

import type { DefaultSize } from "./sizes.ts";
import type { Kit, Look, Range } from "./kit.ts";

export interface Furnishing {
  readonly draw: (k: Kit) => void;
  readonly usual: DefaultSize;
}

const floor = (height: number): DefaultSize => ({ height, base_z: 0, mount: "floor" });

/** Four square legs, `inset` from the edges. */
function legs(k: Kit, look: Look, half: number, inset: number, top: number): void {
  const at = (side: number, reach: number): Range => {
    const out = side * Math.max(half, reach - inset);
    return side < 0 ? [out, out + 2 * half] : [out - 2 * half, out];
  };
  let n = 1;
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      k.box(`leg_${String(n++)}`, look, at(x, k.W), at(y, k.D), [0, top]);
    }
  }
}

/** The back is at -y: it faces +y, toward its table. */
function chair(k: Kit): void {
  const seat = 0.52 * k.h;
  const half = Math.min(15, k.W / 8, k.D / 4);
  k.box("seat_1", "steel_dark", [-k.W, k.W], [-k.D, k.D], [seat - 40, seat]);
  k.box("back_1", "steel_dark", [-k.W, k.W], [-k.D, -k.D + Math.min(35, k.D)], [seat, k.h]);
  legs(k, "steel_dark", half, 20, seat - 40);
}

function officeChair(k: Kit): void {
  const seat = 0.52 * k.h;
  const [w, d] = [0.7 * k.W, 0.7 * k.D];
  k.box("base_1", "rubber", [-k.W, k.W], [-30, 30], [0, 50]);
  k.box("base_2", "rubber", [-30, 30], [-k.D, k.D], [0, 49]);
  k.box("stem_1", "steel_dark", [-30, 30], [-30, 30], [50, seat - 60]);
  k.box("seat_1", "rubber", [-w, w], [-d, d], [seat - 60, seat]);
  k.box("back_1", "rubber", [-w, w], [-d, -d + 60], [seat, k.h]);
}

function table(k: Kit): void {
  const half = Math.min(25, k.W / 8, k.D / 8);
  k.box("top_1", "white_appliance", [-k.W, k.W], [-k.D, k.D], [k.h - 30, k.h]);
  legs(k, "steel_dark", half, 50, k.h - 30);
}

/** A pot and two eight-sided masses of leaves. `foliage_` is painted green: see `materials.ts`. */
function plant(k: Kit): void {
  const ring = (name: string, look: Look, share: number, z: Range): void => {
    const points = Array.from({ length: 8 }, (_, i) => {
      const a = (Math.PI / 4) * (i + 0.5);
      return { x: share * k.W * Math.cos(a), y: share * k.D * Math.sin(a) };
    });
    k.prism(name, look, points, z);
  };
  ring("pot_1", "rubber", 0.6, [0, 0.3 * k.h]);
  ring("foliage_1", "unknown", 1, [0.3 * k.h, 0.72 * k.h]);
  ring("foliage_2", "unknown", 0.65, [0.72 * k.h, k.h]);
}

/** `undefined`: it is drawn like any equipment. */
export function furnishing(eq: {
  readonly label: string;
  readonly group?: "furniture" | "plant" | undefined;
}): Furnishing | undefined {
  if (eq.group === "plant") return { draw: plant, usual: floor(900) };
  if (eq.group !== "furniture") return undefined;
  const words = plain(eq.label);
  if (/\bsillas?\b/.test(words)) {
    const office = /\b(escritorio|oficina)\b/.test(words);
    return { draw: office ? officeChair : chair, usual: floor(850) };
  }
  return /\b(mesas?|mesitas?)\b/.test(words) ? { draw: table, usual: floor(750) } : undefined;
}
