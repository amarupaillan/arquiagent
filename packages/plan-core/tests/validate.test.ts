import { describe, expect, it } from "vitest";

import { BLOCKING_CODES, type Doc, validate } from "../src/index.ts";
import { build, corridorDoc, fixture, pt } from "./helpers.ts";

const codes = (doc: Doc, options?: Parameters<typeof validate>[1]) =>
  validate(doc, options).map((w) => w.code);

describe("validate", () => {
  it("un documento limpio no tiene advertencias", () => {
    expect(validate(corridorDoc())).toEqual([]);
  });

  it("OPENING_OUT_OF_WALL: un vano que sale del muro (documento construido fuera de apply)", () => {
    const doc = corridorDoc();
    doc.openings.o1 = { ...doc.openings.o1!, offset: 3500 };
    expect(codes(doc)).toContain("OPENING_OUT_OF_WALL");
  });

  it("OPENING_OVERLAP: dos vanos solapados en el mismo muro", () => {
    const doc = corridorDoc();
    doc.openings.o2 = { id: "o2", wall_id: "w1", offset: 1000, width: 900, type: "window" };
    expect(codes(doc)).toContain("OPENING_OVERLAP");
  });

  it("REF_NOT_FOUND: un vano que apunta a un muro inexistente", () => {
    const doc = corridorDoc();
    delete doc.walls.w1;
    expect(codes(doc)).toContain("REF_NOT_FOUND");
  });

  it("REF_NOT_FOUND: una cota que usa un equipo inexistente", () => {
    const doc = build([
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "point", at: pt(0, 0) },
        to: { kind: "point", at: pt(900, 0) },
      },
    ]);
    doc.dimensions.d1 = {
      id: "d1",
      from_ref: { kind: "equipment", equipment_id: "eX" },
      to_ref: { kind: "point", at: pt(900, 0) },
      offset: 500,
    };
    expect(codes(doc)).toContain("REF_NOT_FOUND");
  });

  it("EQUIPMENT_WALL_CLASH: un equipo que atraviesa un muro", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(1000, 0), rotation: 0 },
    ]);
    expect(codes(doc)).toContain("EQUIPMENT_WALL_CLASH");
  });

  it("no hay choque si el equipo solo toca el muro por el borde", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(1000, 375), rotation: 0 },
    ]);
    expect(codes(doc)).not.toContain("EQUIPMENT_WALL_CLASH");
  });

  it("EQUIPMENT_OVERLAP: dos equipos que se superponen", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.place", id: "e2", label: "B", position: pt(300, 0), rotation: 0 },
    ]);
    expect(codes(doc)).toContain("EQUIPMENT_OVERLAP");
  });

  it("AISLE_TOO_NARROW: pasillo de 600 mm entre dos equipos con mínimo de 900 mm", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.place", id: "e2", label: "B", position: pt(1200, 0), rotation: 0 },
    ]);
    expect(codes(doc)).toContain("AISLE_TOO_NARROW");
  });

  it("el pasillo mínimo es configurable", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.place", id: "e2", label: "B", position: pt(1200, 0), rotation: 0 },
    ]);
    expect(codes(doc, { minAisleMm: 500 })).not.toContain("AISLE_TOO_NARROW");
  });

  it("un equipo pegado a la pared (distancia cero) no cuenta como pasillo", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "equipment.place", id: "e1", label: "A", position: pt(1000, 375), rotation: 0 },
    ]);
    expect(codes(doc)).not.toContain("AISLE_TOO_NARROW");
  });

  it("DOOR_BLOCKED_BY_EQUIPMENT: un equipo dentro del hueco de una puerta", () => {
    const doc = corridorDoc();
    doc.equipment.e1 = {
      id: "e1",
      label: "Cámara",
      footprint: { w: 600, d: 600 },
      position: pt(950, 300),
      rotation: 0,
      provisional: true,
    };
    expect(codes(doc)).toContain("DOOR_BLOCKED_BY_EQUIPMENT");
  });

  it("una ventana no bloquea por equipos (solo puertas)", () => {
    const doc = corridorDoc();
    doc.openings.o1 = { ...doc.openings.o1!, type: "window" };
    doc.equipment.e1 = {
      id: "e1",
      label: "Cámara",
      footprint: { w: 600, d: 600 },
      position: pt(950, 300),
      rotation: 0,
      provisional: true,
    };
    expect(codes(doc)).not.toContain("DOOR_BLOCKED_BY_EQUIPMENT");
  });

  it("los muros demolish no producen choques", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.mark_demolish", id: "w1" },
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(1000, 0), rotation: 0 },
    ]);
    expect(codes(doc)).not.toContain("EQUIPMENT_WALL_CLASH");
  });

  it("las advertencias salen ordenadas por código e ids y son deterministas", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.place", id: "e2", label: "B", position: pt(300, 0), rotation: 0 },
      { op: "equipment.place", id: "e3", label: "C", position: pt(1400, 0), rotation: 0 },
    ]);
    const first = validate(doc);
    expect(first).toEqual(validate(doc));
    const sorted = [...first].sort((x, y) => x.code.localeCompare(y.code));
    expect(first.map((w) => w.code)).toEqual(sorted.map((w) => w.code));
  });

  it("cada advertencia lleva un código estable, un mensaje en español y ids ordenados", () => {
    const doc = build([
      { op: "equipment.place", id: "e2", label: "B", position: pt(300, 0), rotation: 0 },
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
    ]);
    const [warning] = validate(doc);
    expect(warning?.message).toContain("superponen");
    expect(warning?.ids).toEqual(["e1", "e2"]);
  });
});

describe("equipos y pilares", () => {
  const withPillar = (more: Partial<Doc["elements"][string]> = {}): Doc => {
    const doc = fixture("cocina-simple");
    const { position } = doc.equipment.e1!;
    doc.elements.k1 = {
      id: "k1",
      type: "column",
      path: [{ x: position.x, y: position.y }],
      section: { kind: "rect", w: 300, d: 300 },
      base_z: 0,
      ...more,
    };
    return doc;
  };
  const clashes = (doc: Doc) =>
    validate(doc).filter(({ code }) => code === "EQUIPMENT_ELEMENT_CLASH");

  it("un equipo encima de un pilar no se puede construir", () => {
    expect(clashes(withPillar())).toMatchObject([{ ids: ["e1", "k1"] }]);
    expect(BLOCKING_CODES.has("EQUIPMENT_ELEMENT_CLASH")).toBe(true);
  });

  it("lo que se bota, lo que pasa por arriba y un recorrido no chocan", () => {
    expect(clashes(withPillar({ state: "demolish" }))).toEqual([]);
    expect(clashes(withPillar({ base_z: 2100 }))).toEqual([]);
    const { x, y } = fixture("cocina-simple").equipment.e1!.position;
    expect(
      clashes(
        withPillar({
          path: [
            { x, y },
            { x: x + 500, y },
          ],
        }),
      ),
    ).toEqual([]);
  });
});
