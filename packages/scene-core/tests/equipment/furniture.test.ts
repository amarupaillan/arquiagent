import type { Equipment } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { equipmentSolids } from "../../src/equipment.ts";
import { usualMaterial } from "../../src/materials.ts";
import { meshSolid, openEdges } from "../../src/mesh.ts";

const piece = (label: string, group: Equipment["group"], w: number, d: number): Equipment => ({
  id: "e1",
  label,
  group,
  footprint: { w, d },
  position: { x: 0, y: 0 },
  rotation: 0,
  provisional: true,
});

describe("mobiliario y plantas", () => {
  it.each([
    ["Silla", "furniture", 450, 450],
    ["Silla", "furniture", 420, 120],
    ["Silla de escritorio", "furniture", 640, 640],
    ["Mesa", "furniture", 800, 800],
    ["Planta", "plant", 600, 500],
  ] as const)("%s se reconoce, con pocas caras y sólidos cerrados", (label, group, w, d) => {
    const { solids, assumed } = equipmentSolids(piece(label, group, w, d));
    expect(assumed).not.toContain("kind");
    let triangles = 0;
    for (const solid of solids) {
      const mesh = meshSolid(solid);
      expect(openEdges(mesh)).toBe(0);
      triangles += mesh.indices.length / 3;
      for (const [i, value] of mesh.positions.entries()) {
        if (i % 3 === 0) expect(Math.abs(value)).toBeLessThanOrEqual(w / 2 + 0.01);
      }
    }
    expect(triangles).toBeLessThanOrEqual(90);
  });

  it("la mesa del comedor no es un mesón, y las hojas son verdes", () => {
    const table = equipmentSolids(piece("Mesa", "furniture", 800, 800)).solids;
    expect(table.map((s) => s.part).sort()).toEqual(["leg_1", "leg_2", "leg_3", "leg_4", "top_1"]);
    const leaves = equipmentSolids(piece("Planta", "plant", 500, 500)).solids.filter((s) =>
      s.id.includes("foliage"),
    );
    expect(leaves.map((s) => usualMaterial(s).key)).toEqual(["follaje", "follaje"]);
  });
});
