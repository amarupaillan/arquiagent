import { type Doc, sortedIds } from "../doc.ts";
import { dot, type Point } from "../geometry.ts";
import { type Body, bodyOf, own } from "./body.ts";

export interface Range {
  low: number;
  high: number;
}
export const rangeOf = (points: readonly Point[], axis: Point): Range => {
  const all = points.map((p) => dot(p, axis));
  return { low: Math.min(...all), high: Math.max(...all) };
};
export const apart = (a: Range, b: Range): number => Math.max(a.low - b.high, b.low - a.high);

/** Alto que ocupa. Lo que no lo dice, parte del piso. */
export function heightOf(doc: Doc, id: string): Range {
  const piece = own(doc.equipment, id);
  const low = piece?.base_z ?? 0;
  return { low, high: low + (piece?.height ?? 900) };
}

export const othersOf = (doc: Doc, id: string): Body[] =>
  sortedIds(doc.equipment)
    // Lo que va colgado de ella se mueve con ella.
    .filter((other) => other !== id && !hangsFrom(doc, other, id))
    .flatMap((other) => bodyOf(doc, other) ?? []);

function hangsFrom(doc: Doc, id: string, host: string): boolean {
  const seen = new Set<string>();
  for (let next = id; !seen.has(next);) {
    seen.add(next);
    const to = own(doc.equipment, next)?.attach?.to;
    if (to?.kind !== "equipment") return false;
    if (to.equipment_id === host) return true;
    next = to.equipment_id;
  }
  return false;
}
