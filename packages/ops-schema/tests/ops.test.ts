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
  {
    op: "equipment.place",
    label: "Mesón",
    position: pt,
    rotation: 0,
    build: { stand: "wall" },
  },
  { op: "equipment.set", id: "e1", patch: { build: { stand: "base", shelf: false } } },
  { op: "equipment.set", id: "e1", patch: { build: null } },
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
  {
    op: "opening.add",
    wall_id: "w1",
    offset: 0,
    width: 900,
    type: "window",
    sill: 900,
    head: 2100,
  },
  { op: "opening.move", id: "o1", wall_id: "w2", offset: 300 },
  { op: "soffit.set", id: "s1", patch: { drop: 250, edge: null, attach: null } },
  { op: "soffit.set", id: "s1", patch: { edge: { kind: "chamfer", size: 40 } } },
  {
    op: "equipment.set",
    id: "e1",
    patch: { label: "Horno", height: 900, catalog_id: null, attach: null },
  },
  { op: "space.add", name: "Cocina", use: "kitchen", anchor: pt },
  { op: "space.set", id: "r1", patch: { use: null } },
  { op: "space.delete", id: "r1" },
  { op: "ceiling.add", space_id: "r1", shape: { kind: "flat", h: 2400 } },
  {
    op: "ceiling.set",
    id: "c1",
    patch: {
      shape: {
        kind: "profile",
        origin: pt,
        dir_deg: 90,
        points: [
          { u: 0, h: 2400, bulge: -0.5 },
          { u: 3600, h: 2400 },
        ],
      },
    },
  },
  { op: "ceiling.delete", id: "c1" },
  { op: "level.set", patch: { ceiling_h: 2400 } },
  { op: "level.set", patch: { ceiling_h: null } },
  {
    op: "element.add",
    type: "column",
    path: [pt],
    section: { kind: "rect", w: 300, d: 300 },
    base_z: 0,
  },
  { op: "element.set", id: "k1", patch: { height: null } },
  { op: "element.delete", id: "k1" },
  { op: "fact.set", key: "w1.a", fact: { source: "survey", sure: "verified", error_mm: 2 } },
  { op: "fact.set", key: "level.ceiling_h", fact: null },
  {
    op: "service.add",
    service: "gas",
    host: { on: "wall", wall_id: "w1", offset: 500, side: "left", z: 600 },
    equipment_ids: ["e1"],
  },
  { op: "service.add", service: "exhaust", host: { on: "ceiling", at: pt } },
  {
    op: "service.add",
    service: "drain",
    host: { on: "floor", at: pt },
    run: { to: pt2, width: 200 },
  },
  { op: "service.set", id: "p1", patch: { equipment_ids: [], label: null } },
  { op: "service.delete", id: "p1" },
  {
    op: "equipment.set",
    id: "e1",
    patch: { needs: [{ service: "gas", needed: true, value: "3/4", source: "Ficha" }] },
  },
  { op: "floor_level.add", polygon: [pt, pt2, { x: 0, y: 900 }], shape: { kind: "flat", z: 150 } },
  {
    op: "floor_level.set",
    id: "f1",
    patch: { shape: { kind: "steps", from_z: 0, to_z: 450, dir_deg: 0, count: 3 } },
  },
  { op: "floor_level.delete", id: "f1" },
  {
    op: "finish.set",
    target: "r1:floor",
    finish: { material: "porcelanato", color: "#c3c5c4", tile: { w: 200, h: 200 } },
  },
  { op: "finish.clear", target: "e1/top" },
  { op: "zone.add", polygon: [pt, { x: 1, y: 0 }, { x: 1, y: 1 }], finish: { material: "cobre" } },
  { op: "zone.delete", id: "z1" },
  {
    op: "light.add",
    kind: "linear",
    position: pt,
    z: 2300,
    rotation: 90,
    size: { w: 1200, d: 100 },
    kelvin: 4000,
    lumens: 4000,
  },
  { op: "light.set", id: "l1", patch: { kelvin: 3000, z: null, off: true } },
  { op: "light.delete", id: "l1" },
];

const TRIANGLE = [pt, pt2, { x: 0, y: 900 }];
const INVALID: [string, Record<string, unknown>][] = [
  [
    "un servicio que no existe",
    { op: "service.add", service: "wifi", host: { on: "floor", at: pt } },
  ],
  [
    "una necesidad repetida",
    {
      op: "equipment.set",
      id: "e1",
      patch: {
        needs: [
          { service: "gas", needed: true },
          { service: "gas", needed: false },
        ],
      },
    },
  ],
  [
    "una caída de 30 %",
    {
      op: "floor_level.add",
      polygon: TRIANGLE,
      shape: { kind: "fall", z: 0, percent: 30, service_id: "p1" },
    },
  ],
  [
    "cero gradas",
    {
      op: "floor_level.add",
      polygon: TRIANGLE,
      shape: { kind: "steps", from_z: 0, to_z: 450, dir_deg: 0, count: 0 },
    },
  ],
];

describe("Op: validez por operación", () => {
  it.each(VALID.map((op) => [op.op as string, op]))("acepta una %s válida", (_name, op) => {
    expect(Op.safeParse(op).success).toBe(true);
  });

  it.each(INVALID)("rechaza %s", (_name, op) => {
    expect(Op.safeParse(op).success).toBe(false);
  });

  it("cubre las 45 operaciones de la unión", () => {
    const covered = new Set(VALID.map((op) => op.op));
    expect(covered.size).toBe(OP_NAMES.length);
    expect(OP_NAMES).toHaveLength(45);
  });
});

describe("Op: rechazos", () => {
  it("rechaza una operación desconocida", () => {
    expect(Op.safeParse({ op: "room.add", id: "r1" }).success).toBe(false);
  });

  it.each<Record<string, unknown>>([
    { op: "soffit.set", id: "s1", patch: {} },
    { op: "soffit.set", id: "s1", patch: { polygon: null } },
    { op: "soffit.set", id: "s1", patch: { edge: { kind: "chamfer", size: 5000 } } },
    { op: "equipment.set", id: "e1", patch: {} },
    { op: "equipment.set", id: "e1", patch: { label: null } },
    { op: "equipment.set", id: "e1", patch: { provisional: false } },
    { op: "equipment.set", id: "e1", patch: { position: pt } },
    { op: "equipment.set", id: "e1", patch: { attach: { to: { kind: "wall" }, gap: 0 } } },
    { op: "opening.move", id: "o1", wall_id: "w1" },
    { op: "opening.move", id: "o1", wall_id: "w1", offset: -1 },
    { op: "opening.set", id: "o1", patch: { width: null } },
    { op: "wall.set", id: "w1", patch: { thickness: null } },
    { op: "space.add", name: "", anchor: pt },
    { op: "space.set", id: "r1", patch: { id: "r2" } },
    { op: "ceiling.add", space_id: "r1", shape: { kind: "flat", h: 900 } },
    { op: "ceiling.set", id: "c1", patch: { shape: null } },
    { op: "level.set", patch: {} },
    { op: "level.set", patch: { ceiling_h: 24 } },
    { op: "element.add", type: "tree", path: [pt], section: { kind: "round", diameter: 1 } },
    { op: "element.set", id: "k1", patch: { path: [] } },
    { op: "light.add", kind: "sun", position: pt, kelvin: 4000 },
    { op: "light.add", kind: "panel", position: pt },
    { op: "light.set", id: "l1", patch: {} },
    { op: "light.set", id: "l1", patch: { kelvin: 900 } },
    { op: "fact.set", key: "w1", fact: null },
    { op: "fact.set", key: "w1.a" },
    { op: "finish.set", target: "e1", finish: { material: "cobre", color: "rojo" } },
    { op: "finish.set", target: "e1", finish: { material: "gres", tile: { w: 200 } } },
    { op: "zone.add", polygon: [pt, pt], finish: { material: "cobre" } },
    { op: "fact.set", key: "w1.a", fact: { source: "dream", sure: "read" } },
  ])("rechaza una operación nueva mal formada: %j", (op) => {
    expect(Op.safeParse(op).success).toBe(false);
  });

  it("rechaza una altura suelta en level.set y las operaciones de escena", () => {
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
