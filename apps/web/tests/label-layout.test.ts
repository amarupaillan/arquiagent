import { type Doc, type Drawing, emptyDoc, planDrawing } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import {
  isNamed,
  labelBox,
  layoutLabels,
  layoutTexts,
  type PlacedLabel,
} from "../components/plan/label-layout";

type Box = ReturnType<typeof labelBox>;

const wall = (doc: Doc, id: string, ax: number, ay: number, bx: number, by: number): void => {
  doc.walls[id] = {
    id,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thickness: 200,
    kind: "existing",
  };
};

/** Pieza de 5 × 4 m con puerta, y los equipos que se le pidan: nombre, x, y, ancho y fondo. */
function drawingOf(...items: Array<[string, number, number, number, number]>): Drawing {
  const doc = emptyDoc();
  wall(doc, "w1", -100, -100, 5100, -100);
  wall(doc, "w2", 5100, -100, 5100, 4100);
  wall(doc, "w3", 5100, 4100, -100, 4100);
  wall(doc, "w4", -100, 4100, -100, -100);
  doc.openings.p1 = {
    id: "p1",
    wall_id: "w3",
    offset: 3200,
    width: 900,
    type: "door",
    swing: "left",
    hinge: "start",
  } as Doc["openings"][string];
  items.forEach(([label, x, y, w, d], index) => {
    const id = `e${index + 1}`;
    doc.equipment[id] = {
      id,
      label,
      position: { x: x + w / 2, y: y + d / 2 },
      rotation: 0,
      footprint: { w, d },
      provisional: true,
    };
  });
  return planDrawing(doc);
}

const kitchen = (): Drawing =>
  drawingOf(
    ["mesón", 0, 0, 5000, 600],
    ["lavaplatos", 2200, 100, 600, 400],
    ["cocina 4 platos", 3800, 0, 800, 600],
    ["campana", 3700, 0, 1000, 700],
    ["mesón", 4400, 600, 600, 2650],
  );

const overlaps = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const withoutLeader = (label: PlacedLabel): Box => labelBox({ ...label, leader: null });

describe("layoutLabels", () => {
  it("keeps a label centred inside its equipment when it fits", () => {
    const [label] = layoutLabels(drawingOf(["isla", 1000, 1500, 2000, 900]), 150);
    expect(label?.leader).toBeNull();
    expect(label?.at).toEqual({ x: 2000, y: 1950 });
  });

  it.each([100, 150, 200, 260])("keeps every label legible and apart at %i mm", (size) => {
    const labels = layoutLabels(kitchen(), size);
    expect(labels).toHaveLength(5);
    const boxes = labels.map(withoutLeader);
    boxes.forEach((box, index) => {
      expect(labels[index]?.size).toBeGreaterThanOrEqual(size);
      for (const other of boxes.slice(index + 1)) expect(overlaps(box, other)).toBe(false);
    });
  });

  it("moves a label that does not fit out of its equipment, with a leader line", () => {
    const [label] = layoutLabels(drawingOf(["lavafondos", 2000, 1500, 300, 300]), 180);
    expect(label?.leader).not.toBeNull();
    const own = { x0: 2000, y0: 1500, x1: 2300, y1: 1800 };
    expect(overlaps(withoutLeader(label!), own)).toBe(false);
  });

  it("keeps labels off the walls and the door swing", () => {
    // Al lado de la puerta: el barrido va de x 1000 a 1900 y sube hasta y 3100.
    const [label] = layoutLabels(drawingOf(["lavafondos", 1950, 3700, 300, 300]), 180);
    const box = withoutLeader(label!);
    expect(overlaps(box, { x0: -200, y0: 4000, x1: 5200, y1: 4200 })).toBe(false);
    expect(overlaps(box, { x0: 1000, y0: 3400, x1: 1600, y1: 4000 })).toBe(false);
  });

  it("uses the positions of the printed sheet when there is no minimum", () => {
    const drawing = kitchen();
    const labels = layoutLabels(drawing, 0);
    expect(labels.map(({ at }) => at)).toEqual(drawing.equipment.map(({ text }) => text.at));
  });

  it("measures a turned label along its height", () => {
    const label = {
      id: "a",
      lines: ["refrigerador"],
      size: 100,
      at: { x: 0, y: 0 },
      angle: -90,
      leader: null,
    };
    const box = labelBox(label);
    expect(box.x1 - box.x0).toBeCloseTo(115);
    expect(box.y1 - box.y0).toBeGreaterThan(450);
  });
});

describe("los números de las cotas en la pantalla", () => {
  it("quedan donde los puso el papel si ya se leen", () => {
    const drawing = kitchen();
    expect(layoutTexts(drawing, 0).dims).toEqual(drawing.dims.map((dim) => dim.text));
  });

  it("se agrandan cuando el plano se ve chico", () => {
    const drawing = kitchen();
    const sizes = layoutTexts(drawing, 320).dims.map((text) => text.size);
    expect(sizes).toHaveLength(drawing.dims.length);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(320 * 0.92);
  });
});

describe("un plano grande", () => {
  const casino = drawingOf(
    ...Array.from({ length: 40 }, (_, i): [string, number, number, number, number] => [
      `mesa ${i + 1}`,
      (i % 8) * 620,
      Math.floor(i / 8) * 780,
      560,
      600,
    ]),
  );

  it("visto entero no pone los nombres que no caben: se comerían el plano", () => {
    expect(layoutLabels(casino, 500)).toEqual([]);
    expect(casino.equipment.some(isNamed(casino, 500))).toBe(false);
  });

  it("al acercarse aparecen todos", () => {
    expect(layoutLabels(casino, 120)).toHaveLength(40);
    expect(casino.equipment.every(isNamed(casino, 120))).toBe(true);
  });

  it("en un plano chico están siempre", () => {
    expect(kitchen().equipment.every(isNamed(kitchen(), 900))).toBe(true);
  });
});
