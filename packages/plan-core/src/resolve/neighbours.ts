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

/** Pilares y otras piezas de pie. Un recorrido (una viga, un ducto) va por arriba o pegado a un muro. */
export const standingElements = (doc: Doc): string[] =>
  sortedIds(doc.elements).filter((id) => {
    const element = own(doc.elements, id);
    return element?.path.length === 1 && element.state !== "demolish";
  });

/** Alto que ocupa. Lo que no lo dice, parte del piso; un pilar sin alto llega al cielo. */
export function heightOf(doc: Doc, id: string): Range {
  const element = own(doc.elements, id);
  if (element) {
    const from = element.base_z ?? 0;
    return { low: from, high: from + (element.height ?? Infinity) };
  }
  const piece = own(doc.equipment, id);
  const low = piece?.base_z ?? 0;
  return { low, high: low + (piece?.height ?? 900) };
}

export const othersOf = (doc: Doc, id: string): Body[] =>
  [...sortedIds(doc.equipment), ...standingElements(doc)]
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
