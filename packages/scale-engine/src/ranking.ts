import { givesScale, type ReferenceKind, ScanGeometry } from "@arquiagent/scan-contract";
import type { ScaleReference } from "@arquiagent/scan-contract";
import { check } from "./errors.ts";
import { byCertainty, MAX_REL_ERROR, readReferences, weigh } from "./references.ts";

export interface RankedReference {
  id: string;
  kind: ReferenceKind;
  /** A usual size: whatever comes out of it is provisional. */
  provisional: boolean;
  /** The longest wall with this reference alone, and the error it would have. */
  room_mm: number;
  error_mm: number;
  /** What to improve: marking its ends better, or knowing its real size better. */
  limited_by: "scan" | "real_size";
}

export type Ask = "long_measure" | "equipment_label" | "letter_sheet";

export interface Ranking {
  /** The best first. */
  ranked: RankedReference[];
  /** What to ask the person for, the best first. Empty when there is a real reference. */
  ask: Ask[];
}

/**
 * Which reference to use. The order is the error each would leave in the room, whatever it is. Usual
 * sizes go last, because the scale never uses them next to a real one. Rejected ones, the ceiling
 * and those too blurry to be used are left out.
 */
export function rankReferences(
  geometry: ScanGeometry,
  references: readonly ScaleReference[],
): Ranking {
  const { corners } = check(ScanGeometry, geometry, "INVALID_GEOMETRY");
  const longest = corners.reduce((max, { x, y }, i) => {
    const next = corners[(i + 1) % corners.length] as { x: number; y: number };
    return Math.max(max, Math.hypot(next.x - x, next.y - y));
  }, 0);
  const ranked = readReferences(references)
    .filter(({ status, kind }) => status !== "rejected" && kind !== "ceiling")
    .map(weigh)
    .filter(({ rel_error }) => rel_error <= MAX_REL_ERROR)
    .sort(
      (a, b) =>
        Number(givesScale(b.reference.kind)) - Number(givesScale(a.reference.kind)) ||
        byCertainty(a, b),
    )
    .map((one): RankedReference => {
      const room_mm = longest * one.mm_per_unit;
      return {
        id: one.reference.id,
        kind: one.reference.kind,
        provisional: !givesScale(one.reference.kind),
        room_mm,
        error_mm: room_mm * one.rel_error,
        limited_by: one.rel_scan > one.rel_real ? "scan" : "real_size",
      };
    });
  const known = ranked.some(({ provisional }) => !provisional);
  return { ranked, ask: known ? [] : ["long_measure", "equipment_label", "letter_sheet"] };
}
