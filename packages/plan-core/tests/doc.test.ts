import { describe, expect, it } from "vitest";

import { canonicalJson, docsEqual, emptyDoc } from "../src/index.ts";
import { takeId } from "../src/doc.ts";
import { build, corridorDoc, pt } from "./helpers.ts";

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

describe("takeId (contador de ids)", () => {
  it("devuelve prefijo1 en una colección vacía", () => {
    expect(takeId(emptyDoc(), "w", {})).toBe("w1");
  });

  it("avanza un contador monótono: nunca reutiliza un id", () => {
    const doc = emptyDoc();
    expect(takeId(doc, "w", {})).toBe("w1");
    expect(takeId(doc, "w", {})).toBe("w2");
    expect(takeId(doc, "w", { w1: {} })).toBe("w3");
  });

  it("salta por encima de ids explícitos con el mismo prefijo", () => {
    expect(takeId(emptyDoc(), "w", { w9: {} })).toBe("w10");
  });

  it("ignora ids de otro formato o prefijo", () => {
    expect(takeId(emptyDoc(), "w", { wa: {}, ow3: {} })).toBe("w1");
  });

  it("acepta un documento sin contador (seq ausente) sin lanzar", () => {
    const doc = emptyDoc();
    delete doc.seq;
    expect(takeId(doc, "w", {})).toBe("w1");
  });

  it("no reutiliza el id de un muro borrado", () => {
    const doc = build([
      { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
      { op: "wall.add", a: pt(0, 500), b: pt(1000, 500), thickness: 150 },
      { op: "wall.delete", id: "w2" },
    ]);
    const next = build([{ op: "wall.add", a: pt(0, 900), b: pt(1000, 900), thickness: 150 }], doc);
    expect(Object.keys(next.walls).sort()).toEqual(["w1", "w3"]);
  });

  it("no reutiliza el id de un vano borrado", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "opening.add", wall_id: "w1", offset: 0, width: 900, type: "door" },
      { op: "opening.add", wall_id: "w1", offset: 1000, width: 900, type: "window" },
      { op: "opening.delete", id: "o2" },
    ]);
    const next = build(
      [{ op: "opening.add", wall_id: "w1", offset: 2000, width: 900, type: "window" }],
      doc,
    );
    expect(Object.keys(next.openings).sort()).toEqual(["o1", "o3"]);
  });
});

describe("emptyDoc", () => {
  it("tiene ocho claves: siete colecciones vacías y el contador seq", () => {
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
