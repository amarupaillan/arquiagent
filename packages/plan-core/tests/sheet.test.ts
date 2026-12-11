import { describe, expect, it } from "vitest";

import { type Doc, emptyDoc, planSheet } from "../src/index.ts";

function room(width: number, depth: number): Doc {
  const doc = emptyDoc();
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: depth },
    { x: 0, y: depth },
  ];
  corners.forEach((a, index) => {
    const id = `wall_${index + 1}`;
    doc.walls[id] = {
      id,
      a,
      b: corners[(index + 1) % 4] as { x: number; y: number },
      thickness: 150,
      kind: "existing",
    };
  });
  return doc;
}

describe("planSheet", () => {
  it.each([
    [2000, 1500, "A4", 20],
    [5200, 4000, "A4", 50],
    [12_000, 8000, "A3", 50],
    [30_000, 18_000, "A3", 100],
  ])("pone un plano de %i × %i mm en %s a 1:%i", (width, depth, paper, scale) => {
    const sheet = planSheet(room(width, depth));
    expect([sheet.paper.name, sheet.scale]).toEqual([paper, scale]);
  });

  it("deja el plano con sus cotas dentro de la ventana", () => {
    const { drawing, window, scale } = planSheet(room(9000, 7000));
    expect(drawing.bounds.max_x - drawing.bounds.min_x).toBeLessThanOrEqual(window.width * scale);
    expect(drawing.bounds.max_y - drawing.bounds.min_y).toBeLessThanOrEqual(window.height * scale);
  });

  it("usa el mismo alto de letra en el papel a cualquier escala", () => {
    for (const size of [2000, 5200, 12_000, 30_000]) {
      const { drawing, scale } = planSheet(room(size, size * 0.7));
      expect(drawing.text_mm / scale).toBeCloseTo(3.5);
    }
  });
});
