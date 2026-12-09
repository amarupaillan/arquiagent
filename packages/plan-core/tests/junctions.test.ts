import type { Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { apply, canonicalJson, detectRooms, type Doc, invert } from "../src/index.ts";
import { build, pt } from "./helpers.ts";

/** apply + invert + apply(token) sobre `doc` debe devolver `doc` byte a byte. */
function expectExactRoundTrip(doc: Doc, ops: Op[]): void {
  const applied = apply(doc, ops);
  expect(applied.ok).toBe(true);
  if (!applied.ok) throw new Error(applied.error.message);
  const inverse = invert(doc, ops);
  expect(inverse.ok).toBe(true);
  if (!inverse.ok) throw new Error(inverse.error.message);
  const restored = apply(applied.value, inverse.value);
  expect(restored.ok).toBe(true);
  if (!restored.ok) throw new Error(restored.error.message);
  expect(JSON.stringify(restored.value)).toBe(JSON.stringify(doc));
  expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
}

/** Muro horizontal w1 de 3000 mm con una puerta o1 en 500 mm. */
function baseWall(): Doc {
  return build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
    { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
  ]);
}

describe("unión en T al dibujar (A3)", () => {
  it("un muro sin id que termina a 8 mm del interior de w1 se proyecta sobre su eje", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(1500, 8), b: pt(1500, 3000), thickness: 150 }],
      baseWall(),
    );
    const drawn = Object.values(doc.walls).find((wall) => wall.id !== "w1");
    expect(drawn?.a).toEqual({ x: 1500, y: 0 });
    expect(drawn?.b).toEqual({ x: 1500, y: 3000 });
  });

  it("un extremo a más de la tolerancia (20 mm) del muro no se une", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(1500, 25), b: pt(1500, 3000), thickness: 150 }],
      baseWall(),
    );
    const drawn = Object.values(doc.walls).find((wall) => wall.id !== "w1");
    expect(drawn?.a).toEqual({ x: 1500, y: 25 });
  });

  it("un extremo cercano a un extremo existente tiene prioridad sobre la proyección", () => {
    const doc = build(
      [{ op: "wall.add", a: pt(3010, 0), b: pt(3010, 3000), thickness: 150 }],
      baseWall(),
    );
    const drawn = Object.values(doc.walls).find((wall) => wall.id !== "w1");
    expect(drawn?.a).toEqual({ x: 3000, y: 0 });
  });

  it("con id explícito (restauración) no se proyecta", () => {
    const doc = build(
      [{ op: "wall.add", id: "w2", a: pt(1500, 8), b: pt(1500, 3000), thickness: 150 }],
      baseWall(),
    );
    expect(doc.walls["w2"]?.a).toEqual({ x: 1500, y: 8 });
  });

  it("la proyección no mueve el muro existente ni sus vanos", () => {
    const before = baseWall();
    const doc = build(
      [{ op: "wall.add", a: pt(1500, 8), b: pt(1500, 3000), thickness: 150 }],
      before,
    );
    expect(doc.openings["o1"]).toEqual(before.openings["o1"]);
    expect(doc.walls["w1"]).toEqual(before.walls["w1"]);
  });

  it("deshacer un muro en T restaura el documento byte a byte", () => {
    expectExactRoundTrip(baseWall(), [
      { op: "wall.add", a: pt(1500, 8), b: pt(1500, 3000), thickness: 150 },
    ]);
  });
});

describe("recintos con unión en T", () => {
  it("un divisor dibujado en T parte el recinto en dos", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(0, 3000), b: pt(0, 0), thickness: 150 },
      { op: "wall.add", a: pt(1500, 4), b: pt(1500, 3000), thickness: 150 },
    ]);
    const rooms = detectRooms(doc);
    expect(rooms.map((room) => room.area_mm2)).toEqual([4_500_000, 4_500_000]);
  });

  it("un extremo en T a una altura que no toca el muro no parte el recinto", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(0, 3000), b: pt(0, 0), thickness: 150 },
      { op: "wall.add", id: "w5", a: pt(1500, 40), b: pt(1500, 3000), thickness: 150 },
    ]);
    expect(detectRooms(doc)).toHaveLength(1);
  });

  it("un extremo con id explícito sobre el interior de otro muro también parte el recinto (geometría)", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(0, 3000), b: pt(0, 0), thickness: 150 },
      { op: "wall.add", id: "w5", a: pt(1500, 0), b: pt(1500, 3000), thickness: 150 },
    ]);
    const rooms = detectRooms(doc);
    expect(rooms).toHaveLength(2);
    expect(rooms.map((room) => room.boundary_wall_ids)).toEqual([
      ["w1", "w2", "w3", "w5"],
      ["w1", "w3", "w4", "w5"],
    ]);
  });
});

describe("uniones en T al mover y acotar (regresión de revisión W10)", () => {
  /** Barra w1 (0,0)-(3000,0) con vástago auto en T en (1500,0) hasta (1500,3000). */
  function tDoc(): Doc {
    return build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(1500, 4), b: pt(1500, 3000), thickness: 150 },
    ]);
  }

  it("mover la barra arrastra el extremo en T del vástago (hallazgo: la T se rompía)", () => {
    const doc = tDoc();
    const moved = build([{ op: "wall.move", id: "w1", delta: { x: 0, y: 500 } }], doc);
    expect(moved.walls["w1"]).toMatchObject({ a: pt(0, 500), b: pt(3000, 500) });
    expect(moved.walls["w2"]?.a).toEqual(pt(1500, 500));
    expect(moved.walls["w2"]?.b).toEqual(pt(1500, 3000));
  });

  it("mover la barra en diagonal conserva la T sobre el eje nuevo", () => {
    const doc = tDoc();
    const moved = build([{ op: "wall.move", id: "w1", delta: { x: 200, y: 300 } }], doc);
    // El punto en T se proyecta sobre el eje nuevo (que se desplazó 200, 300).
    expect(moved.walls["w2"]?.a).toEqual(pt(1700, 300));
  });

  it("mover la barra y deshacerlo restaura el documento byte a byte", () => {
    expectExactRoundTrip(tDoc(), [{ op: "wall.move", id: "w1", delta: { x: 0, y: 500 } }]);
  });

  it("mover el vástago reubica su extremo en T sobre la barra, sin mover la barra", () => {
    const doc = tDoc();
    const moved = build([{ op: "wall.move", id: "w2", delta: { x: 100, y: 0 } }], doc);
    expect(moved.walls["w1"]).toEqual(doc.walls["w1"]);
    expect(moved.walls["w2"]?.a).toEqual(pt(1600, 0));
    expect(detectRooms(moved)).toEqual([]);
  });

  it("alargar la barra con dim.set no mueve el punto en T (queda en su posición)", () => {
    const doc = build(
      [
        {
          op: "dim.add",
          id: "d1",
          from: { kind: "wall_end", wall_id: "w1", end: "a" },
          to: { kind: "wall_end", wall_id: "w1", end: "b" },
        },
      ],
      tDoc(),
    );
    const longer = build([{ op: "dim.set", id: "d1", value: 3600, anchor: "from" }], doc);
    expect(longer.walls["w1"]?.b).toEqual(pt(3600, 0));
    expect(longer.walls["w2"]?.a).toEqual(pt(1500, 0));
  });
});
