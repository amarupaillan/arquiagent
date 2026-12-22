import { describe, expect, it } from "vitest";

import { type LabelInput, labelBox, layoutLabels } from "../components/plan/label-layout";

const rect = (x: number, y: number, w: number, d: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];

const item = (
  id: string,
  label: string,
  x: number,
  y: number,
  w: number,
  d: number,
  overhead = false,
): LabelInput => ({ id, label, polygon: rect(x, y, w, d), overhead });

const overlaps = (
  a: { x0: number; y0: number; x1: number; y1: number },
  b: { x0: number; y0: number; x1: number; y1: number },
): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("layoutLabels", () => {
  it("keeps a label inside its equipment when it fits", () => {
    const [label] = layoutLabels([item("a", "mesón", 0, 0, 3000, 600)], [], 100);
    expect(label?.leader).toBeNull();
    expect(label?.at).toEqual({ x: 1500, y: 300 });
    expect(label?.size).toBe(100);
  });

  it("never draws text smaller than the minimum size", () => {
    const [label] = layoutLabels([item("a", "lavaplatos", 0, 0, 600, 400)], [], 140);
    expect(label?.size).toBeGreaterThanOrEqual(140);
  });

  it("moves a hood label off the cooker under it, with a leader line", () => {
    const cooker = item("cooker", "cocina 4 platos", 4000, 200, 800, 600);
    const hood = item("hood", "campana", 3900, 150, 1000, 700, true);
    const labels = layoutLabels([hood, cooker], [], 110);
    const boxes = labels.map(labelBox);
    expect(boxes).toHaveLength(2);
    expect(overlaps(boxes[0]!, boxes[1]!)).toBe(false);
    const hoodLabel = labels.find((label) => label.id === "hood");
    expect(hoodLabel?.leader).not.toBeNull();
  });

  it("does not let labels of neighbours overlap", () => {
    const items = [
      item("a", "freidora doble", 0, 0, 400, 600),
      item("b", "plancha a gas", 400, 0, 400, 600),
      item("c", "cocina 6 platos", 800, 0, 400, 600),
    ];
    const boxes = layoutLabels(items, [], 120).map(labelBox);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlaps(boxes[i]!, boxes[j]!)).toBe(false);
      }
    }
  });

  it("avoids placing an outside label on top of a wall", () => {
    // Equipo pegado a un muro arriba: la etiqueta no cabe dentro y no debe ir sobre el muro.
    const wall = rect(-1000, -200, 4000, 200);
    const [label] = layoutLabels([item("a", "lavafondos", 0, 0, 300, 300)], [wall], 120);
    const box = labelBox(label!);
    expect(overlaps(box, { x0: -1000, y0: -200, x1: 3000, y1: 0 })).toBe(false);
  });

  it("breaks a long name into lines to fit inside", () => {
    const [label] = layoutLabels([item("a", "cocina 4 platos", 0, 0, 700, 700)], [], 100);
    expect(label?.leader).toBeNull();
    expect(label?.lines.length).toBeGreaterThan(1);
  });
});
