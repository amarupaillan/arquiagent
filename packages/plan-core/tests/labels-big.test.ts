import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { draftDrawing } from "../src/drawing.ts";
import { convexOverlap } from "../src/geometry.ts";
import { type Doc, type Drawing, planDrawing, planSheet } from "../src/index.ts";
import { placeLabels, textBounds } from "../src/labels.ts";
import { bigKitchen, crowdedKitchen, randomKitchen } from "./label-helpers.ts";

/** Resumen de dónde quedó cada nombre, a la centésima de milímetro. */
function digest(docs: readonly Doc[]): string {
  const hash = createHash("sha256");
  for (const doc of docs) {
    const draft = draftDrawing(doc);
    // La letra del papel y la que pide la pantalla con el plano entero a la vista.
    for (const min of [0.82, 1.5]) {
      const sizes = {
        label: draft.text_mm * Math.max(0.9, min),
        min: draft.text_mm * min,
        note: draft.text_mm,
      };
      const labels = placeLabels(draft, sizes);
      hash.update(
        JSON.stringify(labels, (_, value: unknown) =>
          typeof value === "number" ? Math.round(value * 100) + 0 : value,
        ),
      );
    }
  }
  return hash.digest("hex").slice(0, 16);
}

describe("los nombres de un plano grande", () => {
  // Sacados con la búsqueda que miraba todo contra todo (5831cd3). Si cambia a propósito dónde va un
  // nombre, se calculan de nuevo.
  it("en los planos chicos cada nombre queda donde quedaba", () => {
    expect(digest([crowdedKitchen()])).toBe("b787c30b35d2ba55");
    expect(digest(Array.from({ length: 60 }, (_, i) => randomKitchen(i + 1)))).toBe(
      "7ac5cac8f36d8d82",
    );
    expect(digest([bigKitchen(20), bigKitchen(45)])).toBe("109fdf041f0ab79e");
  });

  it("300 equipos se acomodan en un momento", () => {
    const doc = bigKitchen(300);
    const start = performance.now();
    const { equipment } = planDrawing(doc);
    // Toma cerca de medio segundo; antes, más de un minuto. Holgado, por si el computador va cargado.
    expect(performance.now() - start).toBeLessThan(4000);
    expect(equipment).toHaveLength(300);
    expect(equipment.every(({ text }) => text.lines.length > 0)).toBe(true);
  });

  it("los que no alcanzaron lugar quedan al medio de su equipo", () => {
    const { equipment } = planDrawing(bigKitchen(300));
    const onTop = equipment.filter(({ text }) => text.leader === null);
    expect(onTop.length).toBeGreaterThan(0);
    for (const { text, center } of onTop) {
      expect(Math.hypot(text.at.x - center.x, text.at.y - center.y)).toBeLessThan(1);
    }
  });

  it("el mismo plano da siempre lo mismo, aunque no alcance para todos", () => {
    expect(planDrawing(bigKitchen(300))).toEqual(planDrawing(bigKitchen(300)));
  });

  it("en el papel se busca más: quedan muchos menos encimados que en la pantalla", () => {
    const doc = bigKitchen(240);
    const onPaper = crowded(planSheet(doc).drawing);
    expect(onPaper).toBeLessThan(crowded(planDrawing(doc)) / 2);
  }, 60_000);
});

/** Cuántos nombres pisan a otro nombre. */
function crowded({ equipment }: Drawing): number {
  const boxes = equipment.map(({ text }) => textBounds({ ...text, leader: null }));
  return boxes.filter((own, i) => boxes.some((other, j) => i !== j && convexOverlap(own, other)))
    .length;
}
