import { describe, expect, it } from "vitest";

import { Op, OP_NAMES } from "../src/index.ts";

const pt = { x: 0, y: 0 };
const pt2 = { x: 4000, y: 0 };

const VALID: Record<string, unknown>[] = [
  { op: "wall.add", a: pt, b: pt2, thickness: 150 },
  { op: "wall.add", id: "w7", a: pt, b: pt2, thickness: 150, kind: "existing" },
  { op: "wall.delete", id: "w1" },
  { op: "wall.mark_demolish", id: "w1" },
  { op: "wall.move", id: "w1", delta: { x: 100, y: -50 } },
  { op: "wall.set", id: "w1", patch: { thickness: 200 } },
  { op: "opening.add", wall_id: "w1", offset: 500, width: 900, type: "door" },
  { op: "opening.add", wall_id: "w1", offset: 0, width: 900, type: "window", swing: "left" },
  { op: "opening.set", id: "o1", patch: { width: 1000 } },
  { op: "opening.delete", id: "o1" },
  {
    op: "soffit.add",
    polygon: [pt, pt2, { x: 4000, y: 300 }],
    drop: 300,
    depth: 400,
  },
  { op: "soffit.delete", id: "s1" },
  { op: "equipment.place", label: "Horno", position: pt, rotation: 90 },
  {
    op: "equipment.place",
    label: "Campana",
    catalog_id: "cat-1",
    position: pt,
    rotation: 0,
    footprint: { w: 1200, d: 800 },
  },
  { op: "equipment.move", id: "e1", position: pt2 },
  { op: "equipment.remove", id: "e1" },
  {
    op: "dim.add",
    from: { kind: "wall_end", wall_id: "w1", end: "a" },
    to: { kind: "wall_end", wall_id: "w1", end: "b" },
  },
  {
    op: "dim.set",
    id: "d1",
    value: 3500,
    anchor: "from",
  },
  { op: "dim.delete", id: "d1" },
  { op: "note.add", position: pt, text: "Revisar extracción" },
  { op: "note.delete", id: "n1" },
  { op: "seq.set", prefix: "w", value: 0 },
];

describe("Op: validez por operación", () => {
  it.each(VALID.map((op) => [op.op as string, op]))("acepta una %s válida", (_name, op) => {
    expect(Op.safeParse(op).success).toBe(true);
  });

  it("cubre las 19 operaciones de la unión (18 de A3 y seq.set interna)", () => {
    const covered = new Set(VALID.map((op) => op.op));
    expect(covered.size).toBe(OP_NAMES.length);
    expect(OP_NAMES).toHaveLength(19);
  });
});

describe("Op: rechazos", () => {
  it("rechaza una operación desconocida", () => {
    expect(Op.safeParse({ op: "room.add", id: "r1" }).success).toBe(false);
  });

  it("rechaza operaciones de levantamiento o escena, fuera de W10", () => {
    expect(Op.safeParse({ op: "level.set", height: 2700 }).success).toBe(false);
    expect(Op.safeParse({ op: "scene.move", id: "e1" }).success).toBe(false);
  });

  it("rechaza claves desconocidas en cualquier operación", () => {
    expect(Op.safeParse({ op: "wall.delete", id: "w1", force: true }).success).toBe(false);
  });

  it("rechaza un muro con espesor en metros en vez de mm", () => {
    expect(Op.safeParse({ op: "wall.add", a: pt, b: pt2, thickness: 0.15 }).success).toBe(false);
  });

  it("rechaza wall.add sin extremo b", () => {
    expect(Op.safeParse({ op: "wall.add", a: pt, thickness: 150 }).success).toBe(false);
  });

  it("rechaza un muro con espesor de 1500 mm", () => {
    expect(Op.safeParse({ op: "wall.add", a: pt, b: pt2, thickness: 1500 }).success).toBe(false);
  });

  it("rechaza un tipo de muro desconocido", () => {
    expect(
      Op.safeParse({ op: "wall.add", a: pt, b: pt2, thickness: 150, kind: "glass" }).success,
    ).toBe(false);
  });

  it("rechaza wall.move con delta fuera de ±1 km", () => {
    expect(Op.safeParse({ op: "wall.move", id: "w1", delta: { x: 2_000_000, y: 0 } }).success).toBe(
      false,
    );
  });

  it("rechaza wall.set con un parche vacío", () => {
    expect(Op.safeParse({ op: "wall.set", id: "w1", patch: {} }).success).toBe(false);
  });

  it("rechaza wall.set que intenta cambiar el id", () => {
    expect(Op.safeParse({ op: "wall.set", id: "w1", patch: { id: "w2" } }).success).toBe(false);
  });

  it("rechaza wall.set con espesor inválido", () => {
    expect(Op.safeParse({ op: "wall.set", id: "w1", patch: { thickness: 5 } }).success).toBe(false);
  });

  it("rechaza opening.add con ancho menor que 300 mm", () => {
    expect(
      Op.safeParse({ op: "opening.add", wall_id: "w1", offset: 0, width: 250, type: "door" })
        .success,
    ).toBe(false);
  });

  it("rechaza opening.add con desplazamiento negativo", () => {
    expect(
      Op.safeParse({ op: "opening.add", wall_id: "w1", offset: -10, width: 900, type: "door" })
        .success,
    ).toBe(false);
  });

  it("rechaza opening.add con tipo de vano desconocido", () => {
    expect(
      Op.safeParse({ op: "opening.add", wall_id: "w1", offset: 0, width: 900, type: "hatch" })
        .success,
    ).toBe(false);
  });

  it("rechaza opening.set con parche vacío", () => {
    expect(Op.safeParse({ op: "opening.set", id: "o1", patch: {} }).success).toBe(false);
  });

  it("rechaza soffit.add con menos de tres vértices", () => {
    expect(Op.safeParse({ op: "soffit.add", polygon: [pt, pt2], drop: 300 }).success).toBe(false);
  });

  it("rechaza soffit.add con caída negativa", () => {
    expect(
      Op.safeParse({ op: "soffit.add", polygon: [pt, pt2, { x: 1, y: 1 }], drop: -1 }).success,
    ).toBe(false);
  });

  it("rechaza equipment.place sin posición", () => {
    expect(Op.safeParse({ op: "equipment.place", label: "Horno", rotation: 0 }).success).toBe(
      false,
    );
  });

  it("rechaza equipment.place con rotación de 720 grados", () => {
    expect(
      Op.safeParse({ op: "equipment.place", label: "Horno", position: pt, rotation: 720 }).success,
    ).toBe(false);
  });

  it("rechaza equipment.place con footprint de 40 mm", () => {
    expect(
      Op.safeParse({
        op: "equipment.place",
        label: "Horno",
        position: pt,
        rotation: 0,
        footprint: { w: 40, d: 800 },
      }).success,
    ).toBe(false);
  });

  it("rechaza equipment.place con etiqueta vacía", () => {
    expect(
      Op.safeParse({ op: "equipment.place", label: "", position: pt, rotation: 0 }).success,
    ).toBe(false);
  });

  it("rechaza equipment.move sin id", () => {
    expect(Op.safeParse({ op: "equipment.move", position: pt }).success).toBe(false);
  });

  it("rechaza dim.add con una referencia de tipo desconocido", () => {
    expect(
      Op.safeParse({
        op: "dim.add",
        from: { kind: "room", room_id: "r" },
        to: { kind: "point", at: pt },
      }).success,
    ).toBe(false);
  });

  it("rechaza dim.set con valor cero", () => {
    expect(Op.safeParse({ op: "dim.set", id: "d1", value: 0, anchor: "from" }).success).toBe(false);
  });

  it("rechaza dim.set con valor negativo", () => {
    expect(Op.safeParse({ op: "dim.set", id: "d1", value: -800, anchor: "center" }).success).toBe(
      false,
    );
  });

  it("rechaza dim.set con un ancla desconocida", () => {
    expect(Op.safeParse({ op: "dim.set", id: "d1", value: 800, anchor: "top" }).success).toBe(
      false,
    );
  });

  it("rechaza note.add con texto vacío", () => {
    expect(Op.safeParse({ op: "note.add", position: pt, text: "" }).success).toBe(false);
  });

  it("rechaza note.add con más de 500 caracteres", () => {
    expect(Op.safeParse({ op: "note.add", position: pt, text: "x".repeat(501) }).success).toBe(
      false,
    );
  });

  it("rechaza un id vacío en wall.delete", () => {
    expect(Op.safeParse({ op: "wall.delete", id: "" }).success).toBe(false);
  });
});
