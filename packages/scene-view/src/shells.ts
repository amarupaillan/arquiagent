import { insidePolygon, type Solid, type Vec2 } from "@arquiagent/scene-core";

const isShell = (solid: Solid): boolean =>
  solid.entity_type === "ceiling" || solid.entity_type === "floor";
const heightOf = ({ entity_type, shape }: Solid): string =>
  shape.kind === "prism"
    ? // How deep a floor goes is under the ground: only its top is seen.
      entity_type === "floor"
      ? JSON.stringify([entity_type, shape.z1, shape.top ?? null])
      : JSON.stringify([entity_type, shape.z0, shape.z1, shape.bottom ?? null])
    : "";

const middleOf = (points: readonly Vec2[]): Vec2 => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});
/** Whether one is over the other: the ceiling of another room says nothing about this one. */
function overlap(a: Solid, b: Solid): boolean {
  if (a.shape.kind !== "prism" || b.shape.kind !== "prism") return false;
  const [p, q] = [a.shape.footprint, b.shape.footprint];
  return insidePolygon(middleOf(p), q) || insidePolygon(middleOf(q), p);
}

/**
 * A new wall also changes the outline of the floor and the ceiling it divides. Drawn as a proposal
 * they would cover the wall. One that changes of height is a change of its own, and is drawn.
 */
export function outlineOnly(solid: Solid, others: ReadonlyMap<string, Solid>): boolean {
  if (!isShell(solid)) return false;
  const twin = others.get(solid.id);
  const near = twin
    ? [twin]
    : [...others.values()].filter((other) => isShell(other) && overlap(solid, other));
  return near.some((other) => heightOf(other) === heightOf(solid));
}
