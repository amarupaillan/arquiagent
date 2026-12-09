import { describe, expect, it } from "vitest";

import { apply, type Doc } from "../src/index.ts";
import { build, corridorDoc, errorOf, pt } from "./helpers.ts";

const wallEnd = (wallId: string, end: "a" | "b") => ({
  kind: "wall_end" as const,
  wall_id: wallId,
  end,
});

/** Muro w1 de 0 a 3000 mm y cota d1 de extremo a extremo. */
const measured = (): Doc =>
  build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
    { op: "dim.add", id: "d1", from: wallEnd("w1", "a"), to: wallEnd("w1", "b") },
  ]);

describe("dim.add", () => {
  it("crea la cota con desplazamiento por defecto de 500 mm", () => {
    expect(measured().dimensions.d1).toEqual({
      id: "d1",
      from_ref: wallEnd("w1", "a"),
      to_ref: wallEnd("w1", "b"),
      offset: 500,
    });
  });

  it("acepta un desplazamiento y un valor de override", () => {
    const doc = build(
      [
        {
          op: "dim.add",
          id: "d2",
          from: wallEnd("w1", "a"),
          to: wallEnd("w1", "b"),
          offset: 800,
          value_override: 3000,
        },
      ],
      measured(),
    );
    expect(doc.dimensions.d2).toMatchObject({ offset: 800, value_override: 3000 });
  });

  it("rechaza una cota entre dos puntos iguales", () => {
    expect(
      errorOf([
        {
          op: "dim.add",
          from: { kind: "point", at: pt(5, 5) },
          to: { kind: "point", at: pt(5, 5) },
        },
      ]).code,
    ).toBe("DIM_DEGENERATE");
  });

  it("rechaza una referencia a un muro inexistente", () => {
    expect(
      errorOf([{ op: "dim.add", from: wallEnd("wX", "a"), to: { kind: "point", at: pt(0, 0) } }])
        .code,
    ).toBe("NOT_FOUND");
  });

  it("rechaza una referencia a un vano inexistente", () => {
    expect(
      errorOf([
        {
          op: "dim.add",
          from: { kind: "opening_edge", opening_id: "oX", edge: "end" },
          to: { kind: "point", at: pt(0, 0) },
        },
      ]).code,
    ).toBe("NOT_FOUND");
  });
});

describe("dim.set", () => {
  it("anclaje from: mueve el extremo 'to' a la distancia pedida, en la misma dirección", () => {
    const doc = build([{ op: "dim.set", id: "d1", value: 3600, anchor: "from" }], measured());
    expect(doc.walls.w1).toMatchObject({ a: pt(0, 0), b: pt(3600, 0) });
  });

  it("anclaje to: mueve el extremo 'from' y deja 'to' fijo", () => {
    const doc = build([{ op: "dim.set", id: "d1", value: 2500, anchor: "to" }], measured());
    expect(doc.walls.w1).toMatchObject({ a: pt(500, 0), b: pt(3000, 0) });
  });

  it("anclaje center: el punto medio queda fijo y se mueven ambos extremos", () => {
    const doc = build([{ op: "dim.set", id: "d1", value: 4000, anchor: "center" }], measured());
    expect(doc.walls.w1).toMatchObject({ a: pt(-500, 0), b: pt(3500, 0) });
  });

  it("arrastra los muros conectados al extremo que se mueve", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 2000), thickness: 150 },
      { op: "dim.add", id: "d1", from: wallEnd("w1", "a"), to: wallEnd("w1", "b") },
      { op: "dim.set", id: "d1", value: 3400, anchor: "from" },
    ]);
    expect(doc.walls.w2?.a).toEqual(pt(3400, 0));
  });

  it("con extremos unidos no finge cumplir la distancia: DIM_CANNOT_CLOSE", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3005, 0), b: pt(3005, 2000), thickness: 150 },
      {
        op: "dim.add",
        id: "d1",
        from: wallEnd("w1", "b"),
        to: wallEnd("w2", "a"),
      },
    ]);
    expect(errorOf([{ op: "dim.set", id: "d1", value: 1000, anchor: "from" }], doc).code).toBe(
      "DIM_CANNOT_CLOSE",
    );
  });

  it("dim.set con el mismo valor que ya tiene no mueve nada, aunque los extremos estén unidos", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3005, 0), b: pt(3005, 2000), thickness: 150 },
      { op: "dim.add", id: "d1", from: wallEnd("w1", "b"), to: wallEnd("w2", "a") },
    ]);
    const same = build([{ op: "dim.set", id: "d1", value: 5, anchor: "from" }], doc);
    expect(same).toEqual(doc);
  });

  it("mueve un equipo referenciado por su centro", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "equipment", equipment_id: "e1" },
        to: { kind: "point", at: pt(1000, 0) },
      },
      { op: "dim.set", id: "d1", value: 1500, anchor: "to" },
    ]);
    expect(doc.equipment.e1?.position).toEqual(pt(-500, 0));
  });

  it("rechaza mover una referencia fija (punto): DIM_REF_FIXED", () => {
    const doc = build([
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "point", at: pt(0, 0) },
        to: { kind: "point", at: pt(1000, 0) },
      },
    ]);
    expect(errorOf([{ op: "dim.set", id: "d1", value: 1200, anchor: "from" }], doc).code).toBe(
      "DIM_REF_FIXED",
    );
  });

  it("rechaza mover un vano desde su borde: DIM_REF_FIXED", () => {
    const doc = build(
      [
        {
          op: "dim.add",
          id: "d1",
          from: { kind: "point", at: pt(0, 0) },
          to: { kind: "opening_edge", opening_id: "o1", edge: "start" },
        },
      ],
      corridorDoc(),
    );
    expect(errorOf([{ op: "dim.set", id: "d1", value: 1200, anchor: "from" }], doc).code).toBe(
      "DIM_REF_FIXED",
    );
  });

  it("rechaza un valor que deja el muro de largo cero o invertido con vano", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 2000, width: 800, type: "door" },
      { op: "dim.add", id: "d1", from: wallEnd("w1", "a"), to: wallEnd("w1", "b") },
    ]);
    expect(errorOf([{ op: "dim.set", id: "d1", value: 1000, anchor: "from" }], doc).code).toBe(
      "OPENING_OUT_OF_WALL",
    );
  });

  it("rechaza un valor cero o negativo por esquema", () => {
    expect(errorOf([{ op: "dim.set", id: "d1", value: 0, anchor: "from" }], measured()).code).toBe(
      "INVALID_OP",
    );
  });

  it("rechaza una cota inexistente", () => {
    expect(
      errorOf([{ op: "dim.set", id: "dX", value: 1000, anchor: "from" }], measured()).code,
    ).toBe("NOT_FOUND");
  });

  it("no mueve nada si la distancia ya es la pedida", () => {
    const before = measured();
    const after = build([{ op: "dim.set", id: "d1", value: 3000, anchor: "from" }], before);
    expect(after.walls).toEqual(before.walls);
  });
});

describe("dim.delete", () => {
  it("borra la cota", () => {
    expect(build([{ op: "dim.delete", id: "d1" }], measured()).dimensions).toEqual({});
  });

  it("rechaza borrar una cota inexistente", () => {
    expect(errorOf([{ op: "dim.delete", id: "dX" }], measured()).code).toBe("NOT_FOUND");
  });

  it("una cota que usa un muro no impide borrar la cota misma", () => {
    expect(apply(measured(), [{ op: "dim.delete", id: "d1" }]).ok).toBe(true);
  });
});
