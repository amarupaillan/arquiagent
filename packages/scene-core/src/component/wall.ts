import { type Component, partSpec, type Wall } from "@arquiagent/ops-schema";

import type { Part } from "../equipment/kit.ts";
import { distance } from "../polygon.ts";
import { prism } from "./added.ts";
import { applyComponent, type Made } from "./apply.ts";

/** What goes through a wall sticks out a little on both sides, to be seen. */
const PROUD = 8;

/**
 * A wall part by part: x along it from its first end, y across it, z from its floor. Its own shape is
 * drawn by `solids.ts`; from here come its material and what was added to it.
 */
export function drawWall(wall: Wall, height: number): Made {
  const length = distance(wall.a, wall.b);
  const half = wall.thickness / 2;
  const frame = { x: [0, length], y: [-half - PROUD, half + PROUD], z: [0, height] } as const;
  const layer = (name: string, y: readonly [number, number], idle: boolean): Part => ({
    name,
    part: name,
    ...(idle ? { idle } : {}),
    look: "wall",
    shape: prism({ x: frame.x, y, z: frame.z }),
  });
  const parts = [
    layer("core", [-half, half], false),
    layer("cladding", [half, half + 1], true),
    layer("paint", [half, half + 1], true),
  ];
  return applyComponent({ parts, frame, counted: new Set() }, wall.component);
}

/** The material seen on a wall: what covers it, or else what it is built of. */
export function wallMaterial(component: Component | undefined): string | undefined {
  const own = (part: string): string | undefined => {
    const spec = component?.parts[part];
    return spec === undefined || spec.hidden === true ? undefined : spec.material;
  };
  return own("cladding") ?? own("paint") ?? partSpec(component, "core").material;
}
