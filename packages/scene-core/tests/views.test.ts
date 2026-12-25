import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { dragged, inView, partAt, partBox, partRect, pieceView } from "../src/index.ts";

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

describe("arrastrar en una vista", () => {
  const front = view("front");
  const shelf = partRect(front, "shelf_2")!;

  it("sin nada cerca va de 5 en 5, y cerca de otra parte se pega a su borde", () => {
    expect(dragged(front, "shelf_2", shelf, "move", 0, -103, 2).v).toBe(shelf.v - 105);
    const post = partRect(front, "post_1")!;
    const short = { ...shelf, u: 0, w: 200 };
    const to = post.u + post.w;
    expect(dragged(front, "shelf_2", short, "move", to + 8, 0, 15).u).toBeCloseTo(to, 3);
  });

  it("estirar un lado deja quieto el otro, y nunca se da vuelta", () => {
    const wider = dragged(front, "shelf_2", shelf, "right", 200, 0, 1);
    expect([wider.u, wider.w]).toEqual([shelf.u, shelf.w + 200]);
    expect(dragged(front, "shelf_2", shelf, "left", 5000, 0, 1).w).toBe(5);
  });

  it("vuelve a la caja de la pieza con el piso abajo", () => {
    const box = partBox(plan, "e1", "shelf_2")!;
    expect(inView(box, "front", shelf)).toEqual(box);
  });
});
