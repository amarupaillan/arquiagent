import { describe, expect, it } from "vitest";

import { Reading, ReadRequest } from "../../lib/imports/contract";
import { DWG_MESSAGE, fileKind, IMPORT_MAX_BYTES, refusal } from "../../lib/imports/file-kind";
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
    ["", "other"],
  ])("%j", (text, kind) => expect(fileKind(bytes(text))).toBe(kind));

  it("dice por qué no lo lee", () => {
    expect(refusal("dwg", 10)).toBe(DWG_MESSAGE);
    expect(refusal("other", 10)).toContain("PDF ni un DXF");
    expect(refusal("pdf", 0)).toContain("vacío");
    expect(refusal("pdf", IMPORT_MAX_BYTES)).toBeNull();
    expect(refusal("dxf", IMPORT_MAX_BYTES + 1)).toContain("50 MB");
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

  it("rechaza lo que no calza", () => {
    expect(bad({ version: 2 })).toBe(false);
    expect(bad({ sorpresa: 1 })).toBe(false);
    expect(bad({ scale: null })).toBe(false);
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

  it("una lista larga se corta y lo dice", () => {
    const notes = Array.from({ length: 100 }, (_, index) => `Aviso ${index}`);
    const { warnings } = detailsOf(reading({ notes, dims: [] }), []);
    expect(warnings).toHaveLength(40);
    expect(warnings.at(-1)).toBe("Y 61 cosas más.");
  });
});
