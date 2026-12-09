import { describe, expect, it } from "vitest";

import { canonicalJson, docsEqual, emptyDoc, nextId } from "../src/index.ts";
import { corridorDoc } from "./helpers.ts";

describe("canonicalJson", () => {
  it("ordena las claves, así el orden de inserción no cambia el resultado", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: 2 }, b: 1 }),
    );
  });

  it("omite las claves con valor undefined", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("conserva el orden de los arrays", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it("docsEqual distingue documentos distintos", () => {
    expect(docsEqual(emptyDoc(), corridorDoc())).toBe(false);
    expect(docsEqual(corridorDoc(), corridorDoc())).toBe(true);
  });
});

describe("nextId", () => {
  it("devuelve prefijo1 en una colección vacía", () => {
    expect(nextId("w", {})).toBe("w1");
  });

  it("toma el máximo numérico + 1, ignorando ids de otro formato", () => {
    expect(nextId("w", { w1: {}, w7: {}, wa: {} })).toBe("w8");
  });
});

describe("emptyDoc", () => {
  it("tiene las siete colecciones vacías", () => {
    expect(Object.keys(emptyDoc()).sort()).toEqual([
      "dimensions",
      "equipment",
      "notes",
      "openings",
      "soffits",
      "underlays",
      "walls",
    ]);
  });
});
