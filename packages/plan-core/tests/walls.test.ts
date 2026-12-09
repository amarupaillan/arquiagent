import { describe, expect, it } from "vitest";

import { apply } from "../src/index.ts";
import { build, corridorDoc, errorOf, pt } from "./helpers.ts";

const base = () =>
  build([{ op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 }]);

describe("wall.add", () => {
  it("crea un muro con el id dado y todos sus campos", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150, kind: "existing" },
    ]);
    expect(doc.walls.w1).toEqual({
      id: "w1",
      a: pt(0, 0),
      b: pt(3000, 0),
      thickness: 150,
      kind: "existing",
    });
  });

  it("asigna un id determinista si no se da (w1, luego w2)", () => {
    const doc = build([
      { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
      { op: "wall.add", a: pt(0, 500), b: pt(1000, 500), thickness: 150 },
    ]);
    expect(Object.keys(doc.walls).sort()).toEqual(["w1", "w2"]);
  });

  it("usa kind new por defecto", () => {
    expect(
      build([{ op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }]).walls.w1
        ?.kind,
    ).toBe("new");
  });

  it("rechaza un id que ya existe", () => {
    expect(
      errorOf([{ op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }], base())
        .code,
    ).toBe("ID_EXISTS");
  });

  it("rechaza un muro de largo cero", () => {
    expect(errorOf([{ op: "wall.add", a: pt(10, 10), b: pt(10, 10), thickness: 150 }]).code).toBe(
      "ZERO_LENGTH",
    );
  });

  it("rechaza una operación que no cumple el esquema, con el índice", () => {
    const error = errorOf([
      { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
      { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 5 },
    ]);
    expect(error.code).toBe("INVALID_OP");
    expect(error.opIndex).toBe(1);
  });

  it("no muta el documento de entrada", () => {
    const original = base();
    const snapshot = JSON.stringify(original);
    build(
      [{ op: "wall.add", id: "w2", a: pt(0, 500), b: pt(1000, 500), thickness: 150 }],
      original,
    );
    expect(JSON.stringify(original)).toBe(snapshot);
  });

  it("une el extremo a menos de 20 mm de un extremo existente (snap en a)", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(4010, 5), b: pt(4000, 3000), thickness: 150 }],
      base(),
    );
    expect(doc.walls.w2?.a).toEqual(pt(4000, 0));
  });

  it("une el extremo b a menos de 20 mm de un extremo existente (snap en b)", () => {
    const doc = build([{ op: "wall.add", a: pt(0, 3000), b: pt(-12, 4), thickness: 150 }], base());
    expect(doc.walls.w2?.b).toEqual(pt(0, 0));
  });

  it("no une un extremo a 25 mm (por encima de la tolerancia)", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(4025, 0), b: pt(4025, 3000), thickness: 150 }],
      base(),
    );
    expect(doc.walls.w2?.a).toEqual(pt(4025, 0));
  });

  it("respeta una tolerancia configurable", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(4060, 0), b: pt(4060, 3000), thickness: 150 }],
      base(),
      {
        snapToleranceMm: 100,
      },
    );
    expect(doc.walls.w2?.a).toEqual(pt(4000, 0));
  });

  it("une el extremo al punto más cercano cuando hay dos candidatos", () => {
    const doc = build([
      { op: "wall.add", id: "wa", a: pt(0, 0), b: pt(0, 1000), thickness: 150 },
      { op: "wall.add", id: "wb", a: pt(10, 0), b: pt(10, 1000), thickness: 150 },
      { op: "wall.add", a: pt(7, 5), b: pt(900, 900), thickness: 150 },
    ]);
    expect(doc.walls.w1?.a).toEqual(pt(10, 0));
  });

  it("con id explícito no aplica unión (restauración exacta)", () => {
    const doc = build(
      [{ op: "wall.add", id: "w2", a: pt(4010, 5), b: pt(4000, 3000), thickness: 150 }],
      base(),
    );
    expect(doc.walls.w2?.a).toEqual(pt(4010, 5));
  });
});

describe("wall.delete", () => {
  it("borra el muro y sus vanos", () => {
    const doc = apply(corridorDoc(), [{ op: "wall.delete", id: "w1" }]);
    expect(doc.ok && Object.keys(doc.value.walls)).toEqual([]);
    expect(doc.ok && Object.keys(doc.value.openings)).toEqual([]);
  });

  it("rechaza borrar un muro que usa una cota", () => {
    const withDim = build(
      [
        {
          op: "dim.add",
          id: "d1",
          from: { kind: "wall_end", wall_id: "w1", end: "a" },
          to: { kind: "wall_end", wall_id: "w1", end: "b" },
        },
      ],
      base(),
    );
    expect(errorOf([{ op: "wall.delete", id: "w1" }], withDim).code).toBe("REF_IN_USE");
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "wall.delete", id: "wX" }]).code).toBe("NOT_FOUND");
  });
});

describe("wall.delete con cotas sobre vanos", () => {
  it("rechaza borrar un muro si una cota usa un borde de uno de sus vanos (no deja cotas colgando)", () => {
    const withDim = build(
      [
        {
          op: "dim.add",
          id: "d1",
          from: { kind: "opening_edge", opening_id: "o1", edge: "start" },
          to: { kind: "point", at: pt(0, 0) },
        },
      ],
      corridorDoc(),
    );
    expect(errorOf([{ op: "wall.delete", id: "w1" }], withDim).code).toBe("REF_IN_USE");
  });
});

describe("wall.mark_demolish", () => {
  it("marca el muro como demolish", () => {
    expect(build([{ op: "wall.mark_demolish", id: "w1" }], base()).walls.w1?.kind).toBe("demolish");
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "wall.mark_demolish", id: "wX" }], base()).code).toBe("NOT_FOUND");
  });
});

describe("wall.set", () => {
  it("cambia el alto del muro", () => {
    expect(
      build([{ op: "wall.set", id: "w1", patch: { height: 2700 } }], base()).walls.w1?.height,
    ).toBe(2700);
  });

  it("rechaza un espesor fuera de límites con INVALID_ENTITY", () => {
    expect(errorOf([{ op: "wall.set", id: "w1", patch: { thickness: 2000 } }], base()).code).toBe(
      "INVALID_OP",
    );
  });

  it("rechaza mover un extremo hasta dejar el muro de largo cero", () => {
    expect(errorOf([{ op: "wall.set", id: "w1", patch: { b: pt(0, 0) } }], base()).code).toBe(
      "ZERO_LENGTH",
    );
  });

  it("rechaza acortar el muro si un vano quedaría afuera", () => {
    expect(
      errorOf([{ op: "wall.set", id: "w1", patch: { b: pt(1000, 0) } }], corridorDoc()).code,
    ).toBe("OPENING_OUT_OF_WALL");
  });

  it("no cambia el id aunque el parche lo pida (rechazo de esquema)", () => {
    expect(errorOf([{ op: "wall.set", id: "w1", patch: { id: "w9" } as never }], base()).code).toBe(
      "INVALID_OP",
    );
  });
});

describe("wall.move", () => {
  it("mueve el muro y sus vanos viajan con él", () => {
    const doc = build([{ op: "wall.move", id: "w1", delta: { x: 300, y: 200 } }], corridorDoc());
    expect(doc.walls.w1).toMatchObject({ a: pt(300, 200), b: pt(4300, 200) });
    expect(doc.openings.o1?.offset).toBe(500);
  });

  it("arrastra el extremo de un muro conectado que coincidía con su extremo", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 3000), thickness: 150 },
      { op: "wall.move", id: "w1", delta: { x: 0, y: 500 } },
    ]);
    expect(doc.walls.w2?.a).toEqual(pt(4000, 500));
    expect(doc.walls.w2?.b).toEqual(pt(4000, 3000));
  });

  it("no mueve extremos de muros que no coinciden con sus extremos ni están en T", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(2000, 100), b: pt(2000, 3000), thickness: 150 },
      { op: "wall.move", id: "w1", delta: { x: 0, y: 500 } },
    ]);
    expect(doc.walls.w2?.a).toEqual(pt(2000, 100));
  });

  it("un extremo en T sobre el muro movido lo sigue (A3: arrastra los muros conectados)", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(2000, 0), b: pt(2000, 3000), thickness: 150 },
      { op: "wall.move", id: "w1", delta: { x: 0, y: 500 } },
    ]);
    expect(doc.walls.w1).toMatchObject({ a: pt(0, 500), b: pt(4000, 500) });
    expect(doc.walls.w2?.a).toEqual(pt(2000, 500));
    expect(doc.walls.w2?.b).toEqual(pt(2000, 3000));
  });

  it("une el extremo movido a un extremo ajeno cercano", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 3000), b: pt(4000, 2000), thickness: 150 },
      { op: "wall.move", id: "w2", delta: { x: 5, y: -2990 } },
    ]);
    expect(doc.walls.w2?.a).toEqual(pt(4000, 0));
    expect(doc.walls.w2?.b).toEqual(pt(4005, -990));
  });

  it("un desplazamiento de cero no colapsa extremos de muros vecinos a menos de 20 mm", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(10, 0), b: pt(10, 3000), thickness: 150 },
    ]);
    const moved = build([{ op: "wall.move", id: "w1", delta: { x: 0, y: 0 } }], doc);
    expect(moved.walls.w2?.a).toEqual(pt(10, 0));
    expect(moved).toEqual(doc);
  });

  it("wall.move con delta no nulo es invertible: +d y luego −d devuelven el documento", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(10, 0), b: pt(10, 3000), thickness: 150 },
    ]);
    const moved = build([{ op: "wall.move", id: "w1", delta: { x: 1, y: 0 } }], doc);
    // El extremo enlazado se desplaza con el mismo +1; no se fija a la posición del muro.
    expect(moved.walls.w2?.a).toEqual(pt(11, 0));
    const back = build([{ op: "wall.move", id: "w1", delta: { x: -1, y: 0 } }], moved);
    expect(back).toEqual(doc);
  });

  it("un desplazamiento que deja un extremo a 15 mm de otro lo une exactamente", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 1000), b: pt(4000, 3000), thickness: 150 },
    ]);
    const moved = build([{ op: "wall.move", id: "w2", delta: { x: -2, y: -985 } }], doc);
    expect(moved.walls.w2?.a).toEqual(pt(4000, 0));
  });

  it("un movimiento de cero tras una unión no cambia el documento", () => {
    const once = build([{ op: "wall.move", id: "w1", delta: { x: 0, y: 0 } }], corridorDoc());
    const twice = build([{ op: "wall.move", id: "w1", delta: { x: 0, y: 0 } }], once);
    expect(twice).toEqual(once);
  });

  it("rechaza mover si un vano de un muro conectado quedaría fuera", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 1000), thickness: 150 },
      { op: "opening.add", id: "o2", wall_id: "w2", offset: 300, width: 500, type: "window" },
    ]);
    expect(errorOf([{ op: "wall.move", id: "w1", delta: { x: 0, y: 800 } }], doc).code).toBe(
      "OPENING_OUT_OF_WALL",
    );
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "wall.move", id: "wX", delta: { x: 1, y: 1 } }]).code).toBe("NOT_FOUND");
  });
});
