import { describe, expect, it } from "vitest";

import { allocId, canonicalJson, docsEqual, emptyDoc } from "../src/index.ts";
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

describe("allocId", () => {
  it("devuelve prefijo1 en una colección vacía", () => {
    expect(allocId(emptyDoc(), "w", {})).toBe("w1");
  });

  it("avanza un contador monótono: nunca reutiliza un id", () => {
    const doc = emptyDoc();
    expect(allocId(doc, "w", {})).toBe("w1");
    expect(allocId(doc, "w", {})).toBe("w2");
    expect(allocId(doc, "w", { w1: {} })).toBe("w3");
  });

  it("salta por encima de ids explícitos con el mismo prefijo", () => {
    expect(allocId(emptyDoc(), "w", { w9: {} })).toBe("w10");
  });

  it("ignora ids de otro formato o prefijo", () => {
    expect(allocId(emptyDoc(), "w", { wa: {}, ow3: {} })).toBe("w1");
  });
});

describe("emptyDoc", () => {
  it("tiene las siete colecciones vacías y el contador de ids", () => {
    expect(Object.keys(emptyDoc()).sort()).toEqual([
      "dimensions",
      "equipment",
      "notes",
      "openings",
      "seq",
      "soffits",
      "underlays",
      "walls",
    ]);
  });
});
