import { describe, expect, it } from "vitest";

import { apply, emptyDoc } from "../src/index.ts";
import { build, errorOf, pt } from "./helpers.ts";

describe("equipment.place", () => {
  it("coloca un equipo sin catálogo como provisional, con footprint por defecto 600×600", () => {
    const doc = build([
      { op: "equipment.place", label: "Freidora", position: pt(1000, 1000), rotation: 0 },
    ]);
    expect(doc.equipment.e1).toEqual({
      id: "e1",
      label: "Freidora",
      footprint: { w: 600, d: 600 },
      position: pt(1000, 1000),
      rotation: 0,
      provisional: true,
    });
  });

  it("un equipo con catalog_id no es provisional", () => {
    const doc = build([
      {
        op: "equipment.place",
        label: "Horno",
        catalog_id: "cat-7",
        position: pt(0, 0),
        rotation: 90,
        footprint: { w: 900, d: 800 },
      },
    ]);
    expect(doc.equipment.e1).toMatchObject({
      catalog_id: "cat-7",
      provisional: false,
      footprint: { w: 900, d: 800 },
    });
  });

  it("rechaza un id de equipo ya usado", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
    ]);
    expect(
      errorOf(
        [{ op: "equipment.place", id: "e1", label: "B", position: pt(0, 0), rotation: 0 }],
        doc,
      ).code,
    ).toBe("ID_EXISTS");
  });

  it("asigna máximo + 1 también tras borrar el último (id determinista)", () => {
    const doc = build([
      { op: "equipment.place", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.place", label: "B", position: pt(2000, 0), rotation: 0 },
      { op: "equipment.remove", id: "e2" },
      { op: "equipment.place", label: "C", position: pt(4000, 0), rotation: 0 },
    ]);
    expect(Object.keys(doc.equipment).sort()).toEqual(["e1", "e2"]);
  });
});

describe("equipment.move", () => {
  const base = () =>
    build([{ op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 45 }]);

  it("cambia la posición y conserva la rotación si no se da", () => {
    const doc = build([{ op: "equipment.move", id: "e1", position: pt(500, 500) }], base());
    expect(doc.equipment.e1).toMatchObject({ position: pt(500, 500), rotation: 45 });
  });

  it("cambia la rotación si se da", () => {
    expect(
      build([{ op: "equipment.move", id: "e1", position: pt(0, 0), rotation: 90 }], base())
        .equipment.e1?.rotation,
    ).toBe(90);
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "equipment.move", id: "eX", position: pt(0, 0) }], base()).code).toBe(
      "NOT_FOUND",
    );
  });
});

describe("equipment.remove", () => {
  it("quita el equipo", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      { op: "equipment.remove", id: "e1" },
    ]);
    expect(doc.equipment).toEqual({});
  });

  it("rechaza quitar un equipo que usa una cota", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "equipment", equipment_id: "e1" },
        to: { kind: "point", at: pt(900, 0) },
      },
    ]);
    expect(errorOf([{ op: "equipment.remove", id: "e1" }], doc).code).toBe("REF_IN_USE");
  });
});

describe("soffit.add", () => {
  const rectangle = [pt(0, 0), pt(2000, 0), pt(2000, 400), pt(0, 400)];

  it("añade una cenefa con id y caída", () => {
    const doc = build([{ op: "soffit.add", polygon: rectangle, drop: 300 }]);
    expect(doc.soffits.s1).toEqual({ id: "s1", polygon: rectangle, drop: 300 });
  });

  it("rechaza una cenefa de área cero (vértices alineados)", () => {
    expect(
      errorOf([{ op: "soffit.add", polygon: [pt(0, 0), pt(1000, 0), pt(2000, 0)], drop: 300 }])
        .code,
    ).toBe("SOFFIT_DEGENERATE");
  });

  it("rechaza una cenefa con caída de 3001 mm", () => {
    expect(errorOf([{ op: "soffit.add", polygon: rectangle, drop: 3001 }]).code).toBe("INVALID_OP");
  });
});

describe("soffit.delete", () => {
  it("borra la cenefa", () => {
    const doc = build([
      { op: "soffit.add", id: "s1", polygon: [pt(0, 0), pt(2000, 0), pt(2000, 400)], drop: 300 },
      { op: "soffit.delete", id: "s1" },
    ]);
    expect(doc.soffits).toEqual({});
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "soffit.delete", id: "sX" }]).code).toBe("NOT_FOUND");
  });
});

describe("note.add y note.delete", () => {
  it("añade una nota con trazos vacíos por defecto", () => {
    const doc = build([{ op: "note.add", position: pt(100, 100), text: "Revisar extracción" }]);
    expect(doc.notes.n1).toEqual({
      id: "n1",
      position: pt(100, 100),
      text: "Revisar extracción",
      stroke_ids: [],
    });
  });

  it("guarda los trazos ligados si se dan", () => {
    const doc = build([
      { op: "note.add", position: pt(0, 0), text: "x", stroke_ids: ["t1", "t2"] },
    ]);
    expect(doc.notes.n1?.stroke_ids).toEqual(["t1", "t2"]);
  });

  it("borra la nota", () => {
    const doc = build([
      { op: "note.add", id: "n1", position: pt(0, 0), text: "x" },
      { op: "note.delete", id: "n1" },
    ]);
    expect(doc.notes).toEqual({});
  });

  it("rechaza borrar una nota inexistente", () => {
    expect(errorOf([{ op: "note.delete", id: "nX" }]).code).toBe("NOT_FOUND");
  });

  it("no altera un documento vacío al aplicar cero operaciones", () => {
    expect(apply(emptyDoc(), [])).toEqual({ ok: true, value: emptyDoc() });
  });
});
