import type { Equipment } from "@arquiagent/ops-schema";
import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { equipmentSolids } from "../../src/equipment.ts";
import { usualMaterial } from "../../src/materials.ts";
import { meshSolid, openEdges } from "../../src/mesh.ts";
import { planSolids } from "../../src/solids.ts";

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
    ["Silla", "furniture", 50, 50],
    ["Silla de escritorio", "furniture", 50, 50],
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
    expect(solids.length).toBeLessThanOrEqual(2);
  });

  it("con poca altura sigue siendo un sólido válido y no pasa de su medida", () => {
    for (const label of ["Silla", "Silla de escritorio", "Mesa"]) {
      const low = { ...piece(label, "furniture", 600, 600), height: 60 };
      for (const { shape } of equipmentSolids(low).solids) {
        const prisms = shape.kind === "group" ? shape.shapes : [shape];
        for (const one of prisms) {
          if (one.kind !== "prism") throw new Error("solo prismas");
          expect(one.z1).toBeGreaterThan(one.z0);
          expect(one.z1).toBeLessThanOrEqual(60);
        }
      }
    }
  });

  it("lo dudoso se ve sin material hasta que se confirme", () => {
    const table = piece("Mesa", "furniture", 800, 800);
    const plan = { ...emptyPlan(), equipment: { e1: table } };
    const doubt = { ...plan, facts: { "e1.label": { sure: "assumed" } } } as unknown as PlanDoc;
    const materials = (of: PlanDoc) =>
      planSolids(of)
        .solids.filter((s) => s.entity === "e1")
        .map((s) => s.material);
    expect(materials(plan)).toEqual([undefined, undefined]);
    expect(materials(doubt)).toEqual(["sin-definir", "sin-definir"]);
    const chosen = { ...table, component: { material: "cobre", parts: {} } };
    expect(materials({ ...doubt, equipment: { e1: chosen } })).toEqual(["cobre", "cobre"]);
  });

  it("la mesa del comedor no es un mesón, y las hojas son verdes", () => {
    const table = equipmentSolids(piece("Mesa", "furniture", 800, 800)).solids;
    expect(table.map((s) => s.part).sort()).toEqual(["legs", "top"]);
    const leaves = equipmentSolids(piece("Planta", "plant", 500, 500)).solids.filter((s) =>
      s.id.includes("foliage"),
    );
    expect(leaves.map((s) => usualMaterial(s).key)).toEqual(["follaje"]);
  });

  it("un mueble en blanco no dibuja su forma de mueble", () => {
    const blank = { ...piece("Mesa", "furniture", 800, 800), build: { blank: true } as const };
    const { solids, assumed } = equipmentSolids(blank);
    expect(solids).toEqual([]);
    expect(assumed).not.toContain("kind");
  });
});
