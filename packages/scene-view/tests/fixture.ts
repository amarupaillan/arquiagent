import type { PlanDoc } from "@arquiagent/plan-contract";
import { apply, emptyDoc } from "@arquiagent/plan-core";

/** A closed room of 4 × 3 m with one chair of the library, turned a quarter. */
export function chairPlan(): PlanDoc {
  const wall = (id: string, a: [number, number], b: [number, number]) =>
    ({
      op: "wall.add",
      id,
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      thickness: 100,
      kind: "existing",
    }) as const;
  const built = apply(emptyDoc(), [
    wall("n", [0, 0], [4000, 0]),
    wall("e", [4000, 0], [4000, 3000]),
    wall("s", [4000, 3000], [0, 3000]),
    wall("w", [0, 3000], [0, 0]),
    {
      op: "equipment.place",
      id: "c1",
      label: "Silla de madera",
      catalog_id: "chair",
      position: { x: 2000, y: 1500 },
      rotation: 90,
      footprint: { w: 600, d: 400 },
      height: 900,
      mount: "floor",
    },
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
