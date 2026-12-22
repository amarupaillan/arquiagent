import { describe, expect, it } from "vitest";

import { type Drawing, planDrawing, planSheet } from "../src/index.ts";
import { type DrawingLabel, placeLabels, textWidth } from "../src/labels.ts";
import {
  addEquipment,
  addOpening,
  crowdedKitchen,
  dimInk,
  labelInk,
  labelProblems,
  placedLabels,
  randomKitchen,
  REAL_WIDTH,
  room,
} from "./label-helpers.ts";

/** Alto de la mayúscula respecto del cuerpo de la letra: es lo que mide el DXF. */
const CAP = 0.7;

/** Lo que hace la pantalla: vuelve a acomodar los nombres con una letra que se lea en píxeles. */
function onScreen(drawing: Drawing, min: number): Array<{ id: string; label: DrawingLabel }> {
  const labels = placeLabels(drawing, {
    label: Math.max(drawing.text_mm * 0.9, min),
    min,
    note: Math.max(drawing.text_mm, min * 0.92),
    dims: Math.max(drawing.text_mm, min * 0.92),
  });
  return drawing.equipment.map((item, index) => ({
    id: item.id,
    label: labels[index] as DrawingLabel,
  }));
}

/** Letra de 14 px con el plano entero en un marco de ese tamaño. */
function fitSize(drawing: Drawing, width: number, height: number): number {
  const b = drawing.bounds;
  return 14 / Math.min(width / (b.max_x - b.min_x), height / (b.max_y - b.min_y));
}

describe("la cocina del reclamo", () => {
  it("no encima ningún nombre en el papel", () => {
    const { drawing } = planSheet(crowdedKitchen());
    expect(labelProblems(drawing, placedLabels(drawing))).toEqual([]);
  });

  it.each([
    [570, 680],
    [960, 680],
    [420, 560],
  ])("ni en la pantalla, con un marco de %i × %i", (width, height) => {
    const drawing = planDrawing(crowdedKitchen());
    const size = fitSize(drawing, width, height);
    const labels = onScreen(drawing, size);
    expect(labelProblems(drawing, labels, Math.max(size, drawing.text_mm))).toEqual([]);
    for (const { label } of labels) expect(label.size).toBeGreaterThanOrEqual(size);
  });

  it("junta la cocina y su campana en un solo nombre de varias líneas", () => {
    const { drawing } = planSheet(crowdedKitchen());
    const text = (id: string) => drawing.equipment.find((item) => item.id === id)?.text;
    const [range, hood] = [text("e3"), text("e4")];
    expect(hood?.joined_to).toBe("e3");
    expect(hood?.size).toBe(range?.size);
    expect(hood?.angle).toBe(range?.angle);
    // Una debajo de la otra, a un renglón de distancia.
    const rows = ((range?.lines.length ?? 0) + (hood?.lines.length ?? 0)) / 2;
    expect((hood?.at.y ?? 0) - (range?.at.y ?? 0)).toBeCloseTo(rows * 1.15 * (range?.size ?? 0));
  });

  it("no baja de 2 mm de mayúscula en el papel", () => {
    const { drawing, scale } = planSheet(crowdedKitchen());
    for (const { text } of drawing.equipment) {
      expect((text.size * CAP) / scale).toBeGreaterThanOrEqual(2 - 1e-9);
    }
  });

  it("da siempre el mismo resultado", () => {
    expect(planSheet(crowdedKitchen())).toEqual(planSheet(crowdedKitchen()));
  });

  it("deja todos los textos dentro de la ventana de la hoja", () => {
    const { drawing, scale, window } = planSheet(crowdedKitchen());
    const { bounds: b } = drawing;
    expect(b.max_x - b.min_x).toBeLessThanOrEqual(window.width * scale);
    expect(b.max_y - b.min_y).toBeLessThanOrEqual(window.height * scale);
    expectInside(drawing);
  });
});

describe("casos sueltos", () => {
  it("mide el texto como la letra del PDF", () => {
    for (const [text, width] of Object.entries(REAL_WIDTH)) {
      expect(textWidth(text)).toBeGreaterThan(width * 0.99);
      expect(textWidth(text)).toBeLessThan(width * 1.03);
    }
  });

  it("no deja un número solo en su renglón", () => {
    const doc = room(3000, 3000);
    addEquipment(doc, "a", "cocina 4 platos", [500, 500, 700, 700]);
    const [item] = planDrawing(doc, { textMm: 175 }).equipment;
    expect(item?.text.lines).toEqual(["cocina", "4 platos"]);
  });

  it("no junta la campana con nada si cubre dos equipos", () => {
    const doc = room(5000, 4000);
    addEquipment(doc, "a", "cocina", [1000, 0, 900, 800]);
    addEquipment(doc, "b", "freidora", [1900, 0, 700, 800]);
    addEquipment(doc, "c", "campana", [900, 0, 1800, 1100]);
    const drawing = planDrawing(doc);
    expect(drawing.equipment.every((item) => item.text.joined_to === undefined)).toBe(true);
    expect(labelProblems(drawing, placedLabels(drawing))).toEqual([]);
  });

  it("acomoda equipos girados en cualquier ángulo", () => {
    const doc = room(6000, 5000);
    addEquipment(doc, "a", "mesón refrigerado", [600, 1500, 2200, 700], 30);
    addEquipment(doc, "b", "horno", [3500, 800, 900, 900], 45);
    addEquipment(doc, "c", "lavafondos", [4200, 3000, 1400, 700], 90);
    const drawing = planDrawing(doc);
    expect(labelProblems(drawing, placedLabels(drawing))).toEqual([]);
  });

  it("corre el nombre del recinto si un equipo le cae encima", () => {
    const doc = room(5000, 4000);
    addEquipment(doc, "isla", "isla", [1800, 1500, 1400, 1000]);
    doc.notes.n = { id: "n", text: "COCINA", position: { x: 2500, y: 1500 }, stroke_ids: [] };
    const [note] = planDrawing(doc).notes;
    expect(note?.at).not.toEqual({ x: 2500, y: 1500 });
    const drawing = planDrawing(doc);
    expect(labelProblems(drawing, placedLabels(drawing))).toEqual([]);
  });

  it("separa las cotas de tramos cortos y no achica la letra bajo el mínimo", () => {
    const doc = room(4000, 3000);
    addOpening(doc, { id: "v1", wall_id: "w1", offset: 200, width: 600, type: "window" });
    addOpening(doc, { id: "v2", wall_id: "w1", offset: 900, width: 600, type: "window" });
    addOpening(doc, { id: "v3", wall_id: "w1", offset: 1550, width: 600, type: "window" });
    const { drawing, scale } = planSheet(doc);
    for (const dim of drawing.dims) {
      expect((dim.text.size * CAP) / scale).toBeGreaterThanOrEqual(2 - 1e-9);
    }
    expect(dimClashes(drawing)).toEqual([]);
  });

  it("aguanta nombres raros: vacío, larguísimo y con emoji", () => {
    const doc = room(3000, 2500);
    addEquipment(doc, "a", "", [0, 0, 600, 600]);
    addEquipment(doc, "b", "refrigerador ".repeat(12), [700, 0, 600, 600]);
    addEquipment(doc, "c", "🍳", [1400, 0, 600, 600]);
    addEquipment(doc, "d", "x".repeat(80), [2100, 0, 300, 300]);
    expect(planDrawing(doc).equipment).toHaveLength(4);
    expect(() => planSheet(doc)).not.toThrow();
  });
});

describe("200 cocinas al azar", () => {
  const seeds = Array.from({ length: 200 }, (_, index) => index + 1);

  it("ningún nombre pisa nada en el papel", () => {
    const failed = seeds.flatMap((seed) => {
      const { drawing } = planSheet(randomKitchen(seed));
      expectInside(drawing);
      return labelProblems(drawing, placedLabels(drawing)).map((text) => `${seed}: ${text}`);
    });
    expect(failed).toEqual([]);
  });

  it("ni en la pantalla", () => {
    const failed = seeds.flatMap((seed) => {
      const drawing = planDrawing(randomKitchen(seed));
      const size = fitSize(drawing, 570, 680);
      const text = Math.max(size, drawing.text_mm);
      return labelProblems(drawing, onScreen(drawing, size), text).map((t) => `${seed}: ${t}`);
    });
    expect(failed).toEqual([]);
  });

  it("demora menos de 20 ms por plano", () => {
    const docs = seeds.map(randomKitchen);
    docs.slice(0, 20).forEach((doc) => planDrawing(doc));
    const once = (doc: (typeof docs)[number]): number => {
      const start = performance.now();
      planDrawing(doc);
      return performance.now() - start;
    };
    // La mejor de tres: lo que se mide es el algoritmo, no lo ocupado que esté el computador.
    const times = docs.map((doc) => Math.min(once(doc), once(doc), once(doc)));
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(20);
  });
});

function dimClashes(drawing: Drawing): string[] {
  const boxes = dimInk(drawing);
  const side = (p: { points: Array<{ x: number; y: number }> }) => ({
    x0: Math.min(...p.points.map((q) => q.x)),
    x1: Math.max(...p.points.map((q) => q.x)),
    y0: Math.min(...p.points.map((q) => q.y)),
    y1: Math.max(...p.points.map((q) => q.y)),
  });
  return boxes.flatMap((a, index) =>
    boxes.slice(index + 1).flatMap((b) => {
      const [p, q] = [side(a), side(b)];
      const hit = p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1;
      return hit ? [`${a.name} pisa ${b.name}`] : [];
    }),
  );
}

function expectInside(drawing: Drawing): void {
  const b = drawing.bounds;
  const points = [
    ...drawing.equipment.flatMap((item) => (item.text.lines[0] ? labelInk(item.text) : [])),
    ...dimInk(drawing).flatMap((dim) => dim.points),
  ];
  for (const p of points) {
    expect(p.x).toBeGreaterThanOrEqual(b.min_x);
    expect(p.x).toBeLessThanOrEqual(b.max_x);
    expect(p.y).toBeGreaterThanOrEqual(b.min_y);
    expect(p.y).toBeLessThanOrEqual(b.max_y);
  }
}
