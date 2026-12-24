import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { partAt, pieceView } from "../src/index.ts";

const plan: PlanDoc = {
  ...emptyPlan(),
  equipment: {
    e1: {
      id: "e1",
      label: "Estantería",
      footprint: { w: 1200, d: 500 },
      position: { x: 0, y: 0 },
      rotation: 0,
      provisional: true,
      height: 1800,
    },
  },
};
const view = (name: "front" | "side" | "top") => {
  const found = pieceView(plan, "e1", name);
  if (!found) throw new Error("no piece");
  return found;
};

describe("la pieza sola", () => {
  it("cada vista mide lo que la pieza, con el piso abajo", () => {
    expect(view("front").box).toEqual({ u: -600, v: -1800, w: 1200, h: 1800 });
    expect(view("side").box).toEqual({ u: -250, v: -1800, w: 500, h: 1800 });
    expect(view("top").box).toEqual({ u: -600, v: -250, w: 1200, h: 500 });
  });

  it("el lápiz toma la repisa aunque pase un poco por fuera", () => {
    const front = view("front");
    const shelf = front.shapes.find((s) => s.part === "shelf_2");
    if (!shelf || "r" in shelf) throw new Error("no shelf_2");
    expect(partAt(front, 0, shelf.v + shelf.h / 2, 20)).toBe("shelf_2");
    expect(partAt(front, 0, shelf.v - 10, 20)).toBe("shelf_2");
  });

  it("lejos de todo no toma nada, y sin equipo no hay vista", () => {
    expect(partAt(view("front"), 5000, 5000, 20)).toBeUndefined();
    expect(pieceView(plan, "e9", "front")).toBeUndefined();
  });
});
