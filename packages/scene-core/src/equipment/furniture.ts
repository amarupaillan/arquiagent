/**
 * Chairs, tables and plants of a dining room. A plan brings hundreds, so each is one or two solids of
 * flat faces: no rounds, which take some 400 triangles each. Every thickness gives way in a piece too
 * low or too narrow for it.
 */
import { plain } from "@arquiagent/plan-core";

import type { DefaultSize } from "./sizes.ts";
import { type Kit, outline, type Range, type Upright } from "./kit.ts";

export interface Furnishing {
  readonly draw: (k: Kit) => void;
  readonly usual: DefaultSize;
}

const floor = (height: number): DefaultSize => ({ height, base_z: 0, mount: "floor" });
const box = (x: Range, y: Range, z: Range): Upright => ({ footprint: outline(x, y), z });

/** Four square legs near the corners. */
function legs(k: Kit, thick: number, inset: number, top: number): Upright[] {
  const at = (side: number, reach: number): Range => {
    const out = reach - Math.min(inset, reach / 8);
    const wide = Math.min(thick, reach / 4);
    return side < 0 ? [-out, -out + wide] : [out - wide, out];
  };
  return [-1, 1].flatMap((x) => [-1, 1].map((y) => box(at(x, k.W), at(y, k.D), [0, top])));
}

/** The back is at -y: it faces +y, toward its table. */
function chair(k: Kit): void {
  const seat = 0.52 * k.h;
  const under = seat - Math.min(40, k.h / 10);
  k.joined("body", "steel_dark", [
    box([-k.W, k.W], [-k.D, k.D], [under, seat]),
    box([-k.W, k.W], [-k.D, -k.D + Math.min(35, k.D)], [seat, k.h]),
    ...legs(k, 30, 20, under),
  ]);
}

function officeChair(k: Kit): void {
  const seat = 0.52 * k.h;
  const base = Math.min(50, k.h / 10);
  const under = seat - Math.min(60, k.h / 10);
  const arm = Math.min(30, k.W / 4, k.D / 4);
  const [w, d] = [0.7 * k.W, 0.7 * k.D];
  k.joined("body", "rubber", [
    box([-k.W, k.W], [-arm, arm], [0, base]),
    box([-arm, arm], [-k.D, -arm], [0, base]),
    box([-arm, arm], [arm, k.D], [0, base]),
    box([-arm, arm], [-arm, arm], [base, under]),
    box([-w, w], [-d, d], [under, seat]),
    box([-w, w], [-d, -d + Math.min(60, d)], [seat, k.h]),
  ]);
}

function table(k: Kit): void {
  const under = k.h - Math.min(30, k.h / 10);
  k.box("top", "white_appliance", [-k.W, k.W], [-k.D, k.D], [under, k.h]);
  k.joined("legs", "steel_dark", legs(k, 50, 50, under));
}

/** A pot and two eight-sided masses of leaves. `foliage` is painted green: see `materials.ts`. */
function plant(k: Kit): void {
  const ring = (share: number, z: Range): Upright => ({
    footprint: Array.from({ length: 8 }, (_, i) => {
      const a = (Math.PI / 4) * (i + 0.5);
      return { x: share * k.W * Math.cos(a), y: share * k.D * Math.sin(a) };
    }),
    z,
  });
  k.joined("pot", "rubber", [ring(0.6, [0, 0.3 * k.h])]);
  k.joined("foliage", "unknown", [ring(1, [0.3 * k.h, 0.72 * k.h]), ring(0.65, [0.72 * k.h, k.h])]);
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
