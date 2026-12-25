import { describe, expect, it } from "vitest";

import { Changes, corrected, toReview } from "../../lib/imports/changes";
import { Reading, ReadRequest } from "../../lib/imports/contract";
import { fileKind, IMPORT_MAX_BYTES, refusal } from "../../lib/imports/file-kind";
import { planNameFrom, shownName } from "../../lib/imports/form";
import { countOf, detailsOf, saidOf } from "../../lib/imports/tell";
import { DetailsSchema } from "../../lib/plans/state";
import { reading } from "./fixture";

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe("qué archivo es", () => {
  it.each([
    ["%PDF-1.7\n", "pdf"],
    [`${"\n".repeat(900)}%PDF-1.4`, "pdf"],
    [`${"\n".repeat(1100)}%PDF-1.4`, "other"],
    ["  0\r\nSECTION\r\n  2\r\nHEADER", "dxf"],
    ["0\nSECTION\n2\nENTITIES", "dxf"],
    ["\xef\xbb\xbf0\nSECTION\n", "dxf"],
    ["999\nhecho por LibreCAD\n999\notra línea\n  0\nSECTION\n", "dxf"],
    ["AutoCAD Binary DXF\r\n\x1a\0", "dxf"],
    ["0\nSECTIONES", "other"],
    ["AC1032\0\0", "dwg"],
    ["\xff\xd8\xff\xe0", "jpeg"],
    ["PK\x03\x04", "other"],
    ["(DWF V06.00)PK\x03\x04", "dwf"],
    ["(DWF V00.34)", "dwf"],
    ['<?xml version="1.0"?>\n<!-- Inkscape -->\n<svg width="420mm">', "svg"],
    ["<html><svg-no></html>", "other"],
    ["II*\0", "tiff"],
    ["MM\0*", "tiff"],
    ["\0\0\0\x18ftypheic", "heic"],
    ["", "other"],
  ])("%j", (text, kind) => expect(fileKind(bytes(text))).toBe(kind));

  it("dice por qué no lo lee", () => {
    expect(refusal("dwg", 10)).toBeNull();
    expect(refusal("other", 10)).toContain("como PDF o como DXF");
    expect(refusal("pdf", 0)).toContain("vacío");
    expect(refusal("pdf", IMPORT_MAX_BYTES)).toBeNull();
    expect(refusal("dxf", IMPORT_MAX_BYTES + 1)).toContain("50 MB");
  });

  it("un zip es DWFx solo si se llama así", () => {
    expect(fileKind(bytes("PK\x03\x04"), "Planta.DWFX")).toBe("dwfx");
    expect(fileKind(bytes("PK\x03\x04"), "planta.docx")).toBe("other");
  });

  it.each([
    ["ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));", "sin nombre", "IFC"],
    ["ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('AP214'));", "pieza.stp", "3D"],
    ["\xff\xfe\xff\x0eS\0k\0e\0t\0c\0h\0U\0p\0 \0M\0o\0d\0e\0l\0", "x", "SketchUp"],
    ["\xd0\xcf\x11\xe0", "Local.rvt", "Revit"],
    ["\xd0\xcf\x11\xe0", "Local.pln", "ArchiCAD"],
    ["lo que sea", "Local.PLN", "ArchiCAD"],
    ["PK\x03\x04", "planos.zip", "Descomprímalo"],
  ])("explica cómo exportar %j (%s)", (text, name, words) => {
    expect(refusal("other", 10, bytes(text), name)).toContain(words);
  });

  it("el nombre se muestra sin rutas ni caracteres raros", () => {
    expect(shownName("C:\\planos\\Cocina\u0000 ñ.PDF", "pdf")).toBe("Cocina ñ.PDF");
    expect(shownName("", "dxf")).toBe("plano.dxf");
    expect(planNameFrom("Cocina Las Lomas.dxf")).toBe("Cocina Las Lomas");
    expect(planNameFrom(".pdf")).toBe("Plano importado");
  });
});

describe("contrato con el lector", () => {
  const bad = (over: object): boolean => Reading.safeParse({ ...reading(), ...over }).success;

  it("acepta una lectura completa", () => {
    expect(Reading.parse(JSON.parse(JSON.stringify(reading())))).toEqual(reading());
  });

  it("una silla es mobiliario: se cuenta aparte y se puede llamar de otra forma", () => {
    const base = reading();
    const chair = {
      op: "equipment.place" as const,
      id: "f1",
      label: "Silla",
      position: { x: 2000, y: 2000 },
      rotation: 0,
      footprint: { w: 430, d: 300 },
      group: "furniture" as const,
    };
    const piece = { kind: "furniture" as const, sure: "read" as const, why: "", clues: [] };
    const read = Reading.parse({
      ...base,
      ops: [...base.ops, chair],
      pieces: [...base.pieces, { ...piece, id: "f1", name: "Silla" }],
    });
    expect(countOf(read.pieces)).toContain("1 mueble");
    const fixed = corrected(read, Changes.parse({ names: [{ id: "f1", name: "Piso alto" }] }));
    expect(fixed.ops.find((op) => "id" in op && op.id === "f1")).toMatchObject({
      label: "Piso alto",
      group: "furniture",
    });

    // Un nombre de equipo encima de una silla también lo dice: no puede salir callado de la lista.
    const sink = corrected(read, Changes.parse({ names: [{ id: "f1", name: "Lavamanos" }] }));
    const washed = sink.ops.find((op) => "id" in op && op.id === "f1");
    expect(washed).toMatchObject({ label: "Lavamanos" });
    expect(washed).not.toHaveProperty("group");
    expect(sink.pieces.find(({ id }) => id === "f1")?.kind).toBe("equipment");

    // Un nombre de mueble no resuelve la duda: solo "Está bien así" la resuelve.
    const unsure = { ...piece, id: "f1", name: "Silla", sure: "assumed" as const };
    const table = Changes.parse({ names: [{ id: "f1", name: "Mesa redonda" }] });
    expect(toReview([unsure], table)).toHaveLength(1);
    expect(toReview([unsure], { ...table, checked: ["f1"] })).toEqual([]);
    for (const name of ["Mesa con lavafondos", "Mesa de prelavado", "Mesas frías"]) {
      const { ops } = corrected(read, Changes.parse({ names: [{ id: "f1", name }] }));
      expect(ops.find((op) => "id" in op && op.id === "f1")).not.toHaveProperty("group");
    }

    // "Es un equipo": deja de ser mueble y queda por nombrar.
    const changes = Changes.parse({ equipment: ["f1", "w1"] });
    const moved = corrected(read, changes);
    const op = moved.ops.find((one) => "id" in one && one.id === "f1");
    expect(op).toMatchObject({ label: "Equipo" });
    expect(op).not.toHaveProperty("group");
    expect(toReview(moved.pieces, changes).map(({ id }) => id)).toContain("f1");
    expect(moved.pieces.find(({ id }) => id === "w1")?.kind).toBe("wall");
    const named = Changes.parse({ ...changes, names: [{ id: "f1", name: "Lavamanos" }] });
    expect(corrected(read, named).ops).toContainEqual({ ...op, label: "Lavamanos" });
  });

  it("rechaza lo que no calza", () => {
    expect(bad({ version: 2 })).toBe(false);
    expect(bad({ sorpresa: 1 })).toBe(false);
    expect(bad({ scale: null })).toBe(false);
    expect(bad({ scale_by: "a ojo" })).toBe(false);
    expect(bad({ scale: { ...reading().scale, mm_per_unit: 0 } })).toBe(false);
    expect(bad({ ops: [{ op: "wall.add", id: "w1" }] })).toBe(false);
    expect(bad({ trace: { ...reading().trace, paths: [[1, 2, 3]] } })).toBe(false);
    expect(bad({ status: "needs_scale", scale: null, ops: [], pieces: [], dims: [] })).toBe(true);
  });

  it("el pedido trae lo que falta y rechaza una zona al revés", () => {
    expect(ReadRequest.parse({})).toEqual({ page: null, area: null, scale: null });
    expect(ReadRequest.safeParse({ area: [10, 0, 5, 5] }).success).toBe(false);
    expect(ReadRequest.safeParse({ path: "/etc/passwd" }).success).toBe(false);
    expect(ReadRequest.safeParse({ scale: { kind: "ratio", n: 0 } }).success).toBe(false);
    const measure = { kind: "measure", a: [0, 0], b: [1, 0], mm: 3200 };
    expect(ReadRequest.safeParse({ scale: measure }).success).toBe(true);
  });
});

describe("lo que se cuenta", () => {
  it("cuenta en palabras", () => {
    expect(countOf(reading().pieces)).toBe("4 muros, 1 puerta, 1 equipo y 1 nombre de recinto");
    expect(countOf([])).toBe("nada");
    expect(saidOf("cocina.pdf", reading({ page: 1 }), true)).toBe(
      "Importé cocina.pdf, página 2, solo una parte",
    );
    expect(saidOf("a.dxf", reading({ kind: "dxf" }), false)).toBe("Importé a.dxf");
  });

  it("guarda las cotas, primero la que no calza, y avisa", () => {
    const details = detailsOf(reading(), [reading().pieces[5]!]);
    expect(DetailsSchema.parse(details)).toEqual(details);
    expect(details.measurements.map((item) => item.check.status)).toEqual(["mismatch", "ok"]);
    expect(details.warnings).toEqual(["Una cota dice 3,20 y en el dibujo mide 3,00 m."]);
    expect(details.assumptions).toEqual(["Equipo: no encontré su nombre."]);
  });

  it("lo escrito que no se pudo unir a nada se avisa, y un lector antiguo no trae la lista", () => {
    const questions = [
      {
        kind: "text" as const,
        subject: "SUBE",
        text: "¿A qué se refiere “SUBE”?",
        at: [[10, 20] as [number, number]],
      },
    ];
    expect(detailsOf(reading({ questions, dims: [] }), []).warnings).toEqual([questions[0]!.text]);
    const old: Partial<Reading> = reading();
    delete old.questions;
    expect(Reading.parse(old).questions).toEqual([]);
  });

  it("una lista larga se corta y lo dice", () => {
    const notes = Array.from({ length: 100 }, (_, index) => `Aviso ${index}`);
    const { warnings } = detailsOf(reading({ notes, dims: [] }), []);
    expect(warnings).toHaveLength(40);
    expect(warnings.at(-1)).toBe("Y 61 cosas más.");
  });
});
