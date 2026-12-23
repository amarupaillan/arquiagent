import { Component, type Equipment, type PartSpec } from "@arquiagent/ops-schema";
import { expect } from "vitest";

import { simpleShapes } from "../../src/component/shape.ts";
import { measure } from "../../src/engine/measure.ts";
import { equipmentSolids } from "../../src/equipment.ts";
import { meshSolid, meshVolume, openEdges } from "../../src/mesh.ts";
import type { Solid } from "../../src/types.ts";
import { bounds, equipment, localPoints } from "../equipment/helpers.ts";

/** A piece with changed parts, checked against the schema first. */
export const changed = (
  label: string,
  parts: Record<string, PartSpec>,
  over: Partial<Equipment> = {},
): Equipment =>
  equipment(label, {
    base_z: 0,
    ...over,
    component: Component.parse({ ...over.component, parts }),
  });

export const partsOf = (eq: Equipment, part: string): Solid[] =>
  equipmentSolids(eq).solids.filter((s) => s.part === part);

/** Width, depth, height and lower edge of a part. */
export function sizeOf(eq: Equipment, part: string): Record<"x" | "y" | "z" | "low", number> {
  const { x, y, z } = boxOf(eq, partsOf(eq, part));
  return { x: x[1] - x[0], y: y[1] - y[0], z: z[1] - z[0], low: z[0] };
}
export const boxOf = (eq: Equipment, solids: readonly Solid[]) =>
  bounds(solids.flatMap((s) => localPoints(s.shape, eq)));

/** The pieces a solid is made of, each one as its box. */
export const piecesOf = (eq: Equipment, solid: Solid) =>
  simpleShapes(solid.shape).map((shape) => bounds(localPoints(shape, eq)));

/** Closed, facing out, and as big as its definition says. */
export function expectSound(solids: readonly Solid[]): void {
  for (const solid of solids) {
    const mesh = meshSolid(solid);
    expect(openEdges(mesh), solid.id).toBe(0);
    const { volume } = measure(solid);
    expect(volume, solid.id).toBeGreaterThan(0);
    expect(Math.abs(meshVolume(mesh) - volume), solid.id).toBeLessThan(1 + volume * 1e-6);
    expect(mesh.positions.every(Number.isFinite), solid.id).toBe(true);
  }
}

/** No two pieces of a part share volume (boxes along the axes). */
export function expectApart(eq: Equipment, solid: Solid): void {
  const boxes = piecesOf(eq, solid);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      const shared = (["x", "y", "z"] as const).every(
        (k) => Math.min(a[k][1], b[k][1]) - Math.max(a[k][0], b[k][0]) > 1e-6,
      );
      expect(shared, `${solid.id}: ${JSON.stringify([a, b])}`).toBe(false);
    }
  });
}
