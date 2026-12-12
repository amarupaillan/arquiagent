import { describe, expect, it } from "vitest";

import { clearLengthsOf, interiorRooms } from "../src/index.ts";
import { build, pt } from "./helpers.ts";

/** Pieza de 5200 x 3800 libres con muros de 150 (ejes corridos 75 mm hacia fuera). */
const kitchen = () =>
  build([
    { op: "wall.add", id: "arriba", a: pt(-75, -75), b: pt(5275, -75), thickness: 150 },
    { op: "wall.add", id: "derecha", a: pt(5275, -75), b: pt(5275, 3875), thickness: 150 },
    { op: "wall.add", id: "abajo", a: pt(-75, 3875), b: pt(5275, 3875), thickness: 150 },
    { op: "wall.add", id: "izquierda", a: pt(-75, -75), b: pt(-75, 3875), thickness: 150 },
  ]);

describe("interiorRooms", () => {
  it("mide la luz entre caras interiores, no entre ejes", () => {
    const doc = kitchen();
    expect(clearLengthsOf(doc, "arriba")).toEqual([5200]);
    expect(clearLengthsOf(doc, "izquierda")).toEqual([3800]);
    expect(interiorRooms(doc)[0]?.area_m2).toBeCloseTo(5.2 * 3.8, 6);
  });

  it("en una L mide cada lado como se ve desde dentro, también el quiebre", () => {
    const t = 150;
    const h = t / 2;
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(-h, -h), b: pt(6000 + h, -h), thickness: t },
      { op: "wall.add", id: "w2", a: pt(6000 + h, -h), b: pt(6000 + h, 2700 + h), thickness: t },
      {
        op: "wall.add",
        id: "w3",
        a: pt(3500 + h, 2700 + h),
        b: pt(6000 + h, 2700 + h),
        thickness: t,
      },
      {
        op: "wall.add",
        id: "w4",
        a: pt(3500 + h, 2700 + h),
        b: pt(3500 + h, 4500 + h),
        thickness: t,
      },
      { op: "wall.add", id: "w5", a: pt(-h, 4500 + h), b: pt(3500 + h, 4500 + h), thickness: t },
      { op: "wall.add", id: "w6", a: pt(-h, -h), b: pt(-h, 4500 + h), thickness: t },
    ]);
    const rooms = interiorRooms(doc);
    expect(rooms).toHaveLength(1);
    expect(["w1", "w2", "w3", "w4", "w5", "w6"].map((id) => clearLengthsOf(doc, id)[0])).toEqual([
      6000, 2700, 2500, 1800, 3500, 4500,
    ]);
    expect(rooms[0]?.area_m2).toBeCloseTo(6 * 4.5 - 2.5 * 1.8, 6);
  });

  it("separa dos recintos con un tabique de otro espesor", () => {
    const doc = build([
      { op: "wall.add", id: "n", a: pt(-75, -75), b: pt(6175, -75), thickness: 150 },
      { op: "wall.add", id: "e", a: pt(6175, -75), b: pt(6175, 3575), thickness: 150 },
      { op: "wall.add", id: "s", a: pt(-75, 3575), b: pt(6175, 3575), thickness: 150 },
      { op: "wall.add", id: "o", a: pt(-75, -75), b: pt(-75, 3575), thickness: 150 },
      { op: "wall.add", id: "tabique", a: pt(4050, -75), b: pt(4050, 3575), thickness: 100 },
    ]);
    expect(interiorRooms(doc)).toHaveLength(2);
    expect(clearLengthsOf(doc, "n").sort()).toEqual([2000, 4000]);
    expect(clearLengthsOf(doc, "tabique")).toEqual([3500, 3500]);
  });

  it("rodea un murete que entra a la pieza sin cerrarla", () => {
    const base = kitchen();
    const doc = build(
      [{ op: "wall.add", id: "murete", a: pt(2000, -75), b: pt(2000, 1200), thickness: 100 }],
      base,
    );
    const rooms = interiorRooms(doc);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.area_m2).toBeCloseTo(5.2 * 3.8 - 0.1 * 1.2, 6);
    expect(clearLengthsOf(doc, "abajo")).toEqual([5200]);
  });

  it("sin recinto cerrado no inventa medidas", () => {
    const doc = build([{ op: "wall.add", id: "w", a: pt(0, 0), b: pt(3000, 0), thickness: 150 }]);
    expect(interiorRooms(doc)).toEqual([]);
    expect(clearLengthsOf(doc, "w")).toEqual([]);
  });
});
