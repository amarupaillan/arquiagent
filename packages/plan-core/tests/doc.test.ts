import { describe, expect, it } from "vitest";

import type { Op } from "@arquiagent/ops-schema";
import { emptyPlan, PlanDoc } from "@arquiagent/plan-contract";

import {
  apply,
  canonicalJson,
  type Doc,
  docsEqual,
  emptyDoc,
  invert,
  validate,
} from "../src/index.ts";
import { takeId } from "../src/doc.ts";
import { build, corridorDoc, fixture, pt } from "./helpers.ts";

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
  it("es un plano de la versión 2 vacío y sin contador (seq ausente)", () => {
    expect(emptyDoc()).toEqual(emptyPlan());
    expect(PlanDoc.safeParse(emptyDoc()).success).toBe(true);
    expect(emptyDoc()).not.toHaveProperty("seq");
  });
});

describe("documento v2", () => {
  it("la igualdad mira la altura, los recintos, los cielos, los elementos y los datos", () => {
    const changes: Array<(doc: Doc) => void> = [
      (doc) => (doc.level.ceiling_h = 2700),
      (doc) => (doc.spaces.r1 = { ...doc.spaces.r1!, name: "Otra" }),
      (doc) => (doc.ceilings.c2 = { ...doc.ceilings.c2!, thickness: 120 }),
      (doc) => (doc.elements.k1 = { ...doc.elements.k1!, base_z: 100 }),
      (doc) => (doc.facts["w1.a"] = { source: "survey", sure: "verified" }),
    ];
    for (const change of changes) {
      const doc = fixture("cocina-en-l");
      change(doc);
      expect(docsEqual(doc, fixture("cocina-en-l"))).toBe(false);
    }
    expect(docsEqual(fixture("cocina-en-l"), fixture("cocina-en-l"))).toBe(true);
  });

  it("el contador no cuenta para la igualdad", () => {
    expect(docsEqual({ ...emptyDoc(), seq: { w: 4 } }, emptyDoc())).toBe(true);
  });

  it("los recintos, cielos y elementos tienen su prefijo de id", () => {
    const doc = fixture("cocina-en-l");
    expect(takeId(doc, "r", doc.spaces)).toBe("r3");
    expect(takeId(doc, "c", doc.ceilings)).toBe("c3");
    expect(takeId(doc, "k", doc.elements)).toBe("k2");
  });

  it("un documento guardado sin version se puede editar y deshacer exacto", () => {
    const v1 = {
      walls: {},
      openings: {},
      soffits: {},
      equipment: {},
      dimensions: {},
      notes: {},
      underlays: {},
    } as unknown as Doc;
    const ops: Op[] = [{ op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }];
    const after = build(ops, v1);
    expect(PlanDoc.safeParse(after).success).toBe(true);
    const undo = invert(v1, ops);
    if (!undo.ok) throw new Error(undo.error.message);
    const back = apply(after, undo.value);
    if (!back.ok) throw new Error(back.error.message);
    expect(JSON.stringify(back.value)).toBe(JSON.stringify(v1));
    expect(docsEqual(v1, emptyDoc())).toBe(true);
    expect(validate(v1)).toEqual([]);
  });
});
