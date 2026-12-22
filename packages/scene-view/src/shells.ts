import type { Solid } from "@arquiagent/scene-core";

const isShell = (solid: Solid): boolean =>
  solid.entity_type === "ceiling" || solid.entity_type === "floor";
const heightOf = ({ entity_type, shape }: Solid): string =>
  shape.kind === "prism"
    ? JSON.stringify([entity_type, shape.z0, shape.z1, shape.bottom ?? null])
    : "";

/**
 * A new wall also changes the outline of the floor and the ceiling it divides. Drawn as a proposal
 * they would cover the wall. One that changes of height is a change of its own, and is drawn.
 */
export function outlineOnly(solid: Solid, others: ReadonlyMap<string, Solid>): boolean {
  if (!isShell(solid)) return false;
  const twin = others.get(solid.id);
  const near = twin ? [twin] : [...others.values()].filter(isShell);
  return near.some((other) => heightOf(other) === heightOf(solid));
}
