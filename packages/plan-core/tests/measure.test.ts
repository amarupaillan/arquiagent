import type { Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import {
  apply,
  checkMeasure,
  type Doc,
  looseEnds,
  planDrawing,
  wrongDimensions,
} from "../src/index.ts";
import { build, pt } from "./helpers.ts";

function edit(doc: Doc, ops: Op[]): Doc {
  const result = apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** 5200 x 3800 libres, muros de 150, ventana arriba a 1200 (1500) y puerta abajo a 600 (900). */
const kitchen = () =>
  build([
    { op: "wall.add", id: "w1", a: pt(-75, -75), b: pt(5275, -75), thickness: 150 },
    { op: "wall.add", id: "w2", a: pt(5275, -75), b: pt(5275, 3875), thickness: 150 },
    { op: "wall.add", id: "w3", a: pt(-75, 3875), b: pt(5275, 3875), thickness: 150 },
    { op: "wall.add", id: "w4", a: pt(-75, -75), b: pt(-75, 3875), thickness: 150 },
    { op: "opening.add", id: "v1", wall_id: "w1", offset: 1275, width: 1500, type: "window" },
    {
      op: "opening.add",
      id: "p1",
      wall_id: "w3",
      offset: 675,
      width: 900,
      type: "door",
      swing: "right",
      hinge: "start",
    },
    {
      op: "equipment.place",
      id: "e1",
      label: "Mesón",
      position: pt(1200, 350),
      rotation: 0,
      footprint: { w: 2400, d: 700 },
    },
  ]);

describe("checkMeasure", () => {
  it("acepta las medidas interiores que el plano cumple", () => {
    const doc = kitchen();
    expect(checkMeasure(doc, { kind: "room_side", wall_id: "w1" }, 5200).status).toBe("ok");
    expect(checkMeasure(doc, { kind: "between_walls", wall_a: "w1", wall_b: "w3" }, 3800)).toEqual({
      status: "ok",
      actual: 3800,
    });
    expect(checkMeasure(doc, { kind: "outside_walls", wall_a: "w1", wall_b: "w3" }, 4100)).toEqual({
      status: "ok",
      actual: 4100,
    });
    expect(
      checkMeasure(doc, { kind: "opening_from_wall", opening_id: "p1", wall_id: "w4" }, 600),
    ).toEqual({ status: "ok", actual: 600 });
    expect(checkMeasure(doc, { kind: "opening_width", opening_id: "v1" }, 1500).status).toBe("ok");
    expect(checkMeasure(doc, { kind: "equipment_size", equipment_id: "e1" }, 700).status).toBe(
      "ok",
    );
    expect(
      checkMeasure(doc, { kind: "equipment_from_wall", equipment_id: "e1", wall_id: "w2" }, 2800),
    ).toEqual({ status: "ok", actual: 2800 });
  });

  it("avisa cuando el plano no da la medida escrita y dice cuánto da", () => {
    const doc = kitchen();
    expect(checkMeasure(doc, { kind: "room_side", wall_id: "w1" }, 5350)).toEqual({
      status: "mismatch",
      actual: 5200,
    });
  });

  it("comprueba cuánto se corrió una puerta, un muro o un equipo", () => {
    const before = kitchen();
    const after = edit(before, [
      { op: "opening.set", id: "p1", patch: { offset: 1175 } },
      { op: "wall.move", id: "w2", delta: { x: 400, y: 0 } },
      { op: "equipment.move", id: "e1", position: pt(1200, 650) },
    ]);
    const moved = (id: string, mm: number) =>
      checkMeasure(after, { kind: "moved", id }, mm, before).status;
    expect(moved("p1", 500)).toBe("ok");
    expect(moved("w2", 400)).toBe("ok");
    expect(moved("e1", 300)).toBe("ok");
    expect(checkMeasure(after, { kind: "moved", id: "p1" }, 600, before)).toEqual({
      status: "mismatch",
      actual: 500,
    });
    expect(checkMeasure(after, { kind: "moved", id: "p1" }, 500).status).toBe("unchecked");
    expect(moved("no-existe", 500)).toBe("unchecked");
  });

  it("comprueba también pilares, ductos y cenefas", () => {
    const doc = build(
      [
        {
          op: "element.add",
          id: "k1",
          type: "column",
          path: [pt(3000, 2300)],
          section: { kind: "rect", w: 400, d: 300 },
          base_z: 0,
        },
        {
          op: "element.add",
          id: "k2",
          type: "duct",
          path: [pt(4900, 300)],
          section: { kind: "round", diameter: 250 },
          base_z: 0,
        },
        {
          op: "soffit.add",
          id: "s1",
          polygon: [pt(0, 0), pt(5200, 0), pt(5200, 600), pt(0, 600)],
          drop: 300,
        },
      ],
      kitchen(),
    );
    const size = (id: string, mm: number) =>
      checkMeasure(doc, { kind: "equipment_size", equipment_id: id }, mm);
    expect(size("k1", 400).status).toBe("ok");
    expect(size("k1", 300).status).toBe("ok");
    expect(size("k1", 500)).toEqual({ status: "mismatch", actual: 400 });
    expect(size("k2", 250).status).toBe("ok");
    expect(size("s1", 600).status).toBe("ok");
    expect(size("s1", 300).status).toBe("ok");
    expect(size("s1", 450).status).toBe("mismatch");
    const gap = (id: string, wall: string, mm: number) =>
      checkMeasure(doc, { kind: "equipment_from_wall", equipment_id: id, wall_id: wall }, mm);
    expect(gap("k1", "w4", 2800)).toEqual({ status: "ok", actual: 2800 });
    expect(gap("k1", "w1", 2150).status).toBe("ok");
    expect(gap("k1", "w4", 3000)).toEqual({ status: "mismatch", actual: 2800 });
    expect(gap("k2", "w1", 175).status).toBe("ok");
    expect(gap("s1", "w1", 0).status).toBe("ok");
  });

  it("una viga que corre no tiene un largo y un ancho que comparar", () => {
    const beam = build(
      [
        {
          op: "element.add",
          id: "k1",
          type: "beam",
          path: [pt(0, 2000), pt(5200, 2000)],
          section: { kind: "rect", w: 200, d: 400 },
          base_z: 2200,
        },
      ],
      kitchen(),
    );
    const target = { kind: "equipment_size", equipment_id: "k1" } as const;
    expect(checkMeasure(beam, target, 200).status).toBe("ok");
    expect(
      checkMeasure(beam, { kind: "equipment_from_wall", equipment_id: "k1", wall_id: "w1" }, 1900)
        .status,
    ).toBe("unchecked");
  });

  it("no da por buena una medida que no puede comprobar", () => {
    const doc = kitchen();
    expect(checkMeasure(doc, { kind: "other" }, 2400).status).toBe("unchecked");
    expect(checkMeasure(doc, { kind: "room_side", wall_id: "nada" }, 2400).status).toBe(
      "unchecked",
    );
    expect(checkMeasure(doc, { kind: "opening_width", opening_id: "toString" }, 900).status).toBe(
      "unchecked",
    );
    expect(
      checkMeasure(doc, { kind: "between_walls", wall_a: "w1", wall_b: "w2" }, 3800).status,
    ).toBe("unchecked");
  });
});

describe("looseEnds", () => {
  it("encuentra la esquina que quedó abierta por medio espesor y calla si todo cierra", () => {
    expect(looseEnds(kitchen())).toEqual([]);
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 75), b: pt(4000, 3000), thickness: 150 },
    ]);
    expect(looseEnds(doc)).toContainEqual({
      wall_id: "w2",
      end: "a",
      near_wall_id: "w1",
      gap: 75,
    });
  });
});

describe("planDrawing", () => {
  it("acota cada lado por dentro y encadena puertas y ventanas sin repetir totales", () => {
    const values = planDrawing(kitchen())
      .dims.map((dim) => Math.round(dim.value))
      .sort((a, b) => a - b);
    expect(values).toEqual([600, 900, 1200, 1500, 2500, 3700, 3800, 5200]);
  });

  it("dibuja la hoja hacia el lado y con la bisagra que se pidió", () => {
    const door = planDrawing(kitchen()).openings.find((opening) => opening.id === "p1");
    // Muro de abajo, de izquierda a derecha: `right` abre hacia arriba; `start` es la izquierda.
    expect(door?.arcs).toHaveLength(1);
    const arc = door?.arcs[0];
    expect(arc?.center.x).toBeCloseTo(600, 6);
    expect(arc?.from.y).toBeCloseTo(3875 - 900, 6);
    expect(arc?.to.x).toBeCloseTo(1500, 6);
  });

  it("cierra las esquinas: el punto exterior de la L queda cubierto", () => {
    const joints = planDrawing(kitchen()).walls.flatMap((wall) => wall.joints);
    expect(joints).toHaveLength(4);
    const tips = joints.map((joint) => joint[2]).map((p) => [p?.x, p?.y]);
    expect(tips).toContainEqual([-150, -150]);
    expect(tips).toContainEqual([5350, 3950]);
  });

  it("un plano vacío no se cae", () => {
    const drawing = planDrawing(build([]));
    expect(drawing.walls).toEqual([]);
    expect(drawing.bounds.max_x).toBeGreaterThan(drawing.bounds.min_x);
  });
});

describe("wrongDimensions", () => {
  const dimension = (value_override?: number): Op =>
    ({
      op: "dim.add",
      id: "d1",
      from: { kind: "wall_end", wall_id: "w1", end: "a" },
      to: { kind: "wall_end", wall_id: "w1", end: "b" },
      ...(value_override === undefined ? {} : { value_override }),
    }) as Op;

  it("delata un número escrito encima que no es lo que mide el plano", () => {
    expect(wrongDimensions(edit(kitchen(), [dimension(6000)]))).toEqual([
      { id: "d1", written: 6000, actual: 5350 },
    ]);
  });

  it("acepta el número redondeado y la cota sin número escrito", () => {
    expect(wrongDimensions(edit(kitchen(), [dimension(5352)]))).toEqual([]);
    expect(wrongDimensions(edit(kitchen(), [dimension()]))).toEqual([]);
  });
});
