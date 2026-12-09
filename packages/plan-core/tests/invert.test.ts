import { describe, expect, it } from "vitest";

import type { Op } from "@arquiagent/ops-schema";
import { apply, invert } from "../src/index.ts";
import { canonicalJson, type Doc, emptyDoc } from "../src/index.ts";
import { build, corridorDoc, pt, squareDoc } from "./helpers.ts";

/** Comprueba apply(apply(doc, ops), invert(doc, ops)) == doc, byte a byte (canonicalJson, incluido seq). */
function assertRoundTrip(doc: Doc, ops: Op[]): void {
  const applied = apply(doc, ops);
  if (!applied.ok) throw new Error(`apply falló: ${applied.error.message}`);
  const inverse = invert(doc, ops);
  if (!inverse.ok) throw new Error(`invert falló: ${inverse.error.message}`);
  const restored = apply(applied.value, inverse.value);
  if (!restored.ok) throw new Error(`la inversa no se aplica: ${restored.error.message}`);
  expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
  expect(JSON.stringify(restored.value)).toBe(JSON.stringify(doc));
}

const wallDoc = () =>
  build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150, kind: "existing" },
    { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 3000), thickness: 150 },
  ]);

describe("invert: orden de claves y entidades recreadas", () => {
  it("un wall.set no-op sobre un documento con claves reordenadas vuelve con JSON exacto", () => {
    const doc: Doc = emptyDoc();
    doc.walls.w1 = { thickness: 150, id: "w1", kind: "new", b: pt(4000, 0), a: pt(0, 0) };
    const ops: Op[] = [{ op: "wall.set", id: "w1", patch: { thickness: 150 } }];
    const after = apply(doc, ops);
    expect(after.ok).toBe(true);
    const undo = invert(doc, ops);
    if (!undo.ok) throw new Error("invert");
    const restored = apply(after.ok ? after.value : doc, undo.value);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(JSON.stringify(restored.value)).toBe(JSON.stringify(doc));
  });

  it("borrar w1 y recrearlo con id y geometría idénticas deja JSON exacto al deshacer", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(0, 3000), b: pt(4000, 3000), thickness: 150 },
    ]);
    assertRoundTrip(doc, [
      { op: "wall.delete", id: "w1" },
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
    ]);
  });

  it("deshacer deja una colección vacía exactamente igual", () => {
    const doc = emptyDoc();
    assertRoundTrip(doc, [{ op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }]);
    const ops: Op[] = [{ op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }];
    const after = apply(doc, ops);
    const undo = invert(doc, ops);
    if (!after.ok || !undo.ok) throw new Error("setup");
    const restored = apply(after.value, undo.value);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(JSON.stringify(restored.value.walls)).toBe("{}");
  });
});

describe("invert: round trip por tipo de operación (A3)", () => {
  it("wall.add", () => {
    assertRoundTrip(wallDoc(), [{ op: "wall.add", a: pt(0, 3000), b: pt(0, 0), thickness: 150 }]);
  });

  it("wall.delete (restaura el muro y sus vanos)", () => {
    assertRoundTrip(corridorDoc(), [{ op: "wall.delete", id: "w1" }]);
  });

  it("wall.mark_demolish", () => {
    assertRoundTrip(wallDoc(), [{ op: "wall.mark_demolish", id: "w2" }]);
  });

  it("wall.move (con muros conectados)", () => {
    assertRoundTrip(wallDoc(), [{ op: "wall.move", id: "w1", delta: { x: 0, y: 400 } }]);
  });

  it("wall.set (cambia extremos, espesor y alto)", () => {
    assertRoundTrip(wallDoc(), [
      { op: "wall.set", id: "w1", patch: { b: pt(3500, 0), thickness: 200, height: 2700 } },
    ]);
  });

  it("opening.add", () => {
    assertRoundTrip(corridorDoc(), [
      { op: "opening.add", wall_id: "w1", offset: 2000, width: 900, type: "window" },
    ]);
  });

  it("opening.set (incluye sill y head)", () => {
    const doc = build(
      [{ op: "opening.set", id: "o1", patch: { sill: 900, head: 2100 } }],
      corridorDoc(),
    );
    assertRoundTrip(doc, [{ op: "opening.set", id: "o1", patch: { width: 1000, sill: 0 } }]);
  });

  it("opening.delete", () => {
    assertRoundTrip(corridorDoc(), [{ op: "opening.delete", id: "o1" }]);
  });

  it("soffit.add", () => {
    assertRoundTrip(emptyDoc(), [
      { op: "soffit.add", polygon: [pt(0, 0), pt(2000, 0), pt(2000, 400)], drop: 300, depth: 350 },
    ]);
  });

  it("soffit.delete", () => {
    const doc = build([
      { op: "soffit.add", id: "s1", polygon: [pt(0, 0), pt(2000, 0), pt(2000, 400)], drop: 300 },
    ]);
    assertRoundTrip(doc, [{ op: "soffit.delete", id: "s1" }]);
  });

  it("equipment.place (con catálogo y footprint)", () => {
    assertRoundTrip(emptyDoc(), [
      {
        op: "equipment.place",
        label: "Horno",
        catalog_id: "cat-1",
        position: pt(100, 200),
        rotation: 90,
        footprint: { w: 900, d: 800 },
      },
    ]);
  });

  it("equipment.move", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
    ]);
    assertRoundTrip(doc, [
      { op: "equipment.move", id: "e1", position: pt(700, 700), rotation: 45 },
    ]);
  });

  it("equipment.remove", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "A", position: pt(0, 0), rotation: 0 },
    ]);
    assertRoundTrip(doc, [{ op: "equipment.remove", id: "e1" }]);
  });

  it("dim.add", () => {
    assertRoundTrip(squareDoc(), [
      {
        op: "dim.add",
        from: { kind: "wall_end", wall_id: "w1", end: "a" },
        to: { kind: "wall_end", wall_id: "w1", end: "b" },
        offset: 700,
        value_override: 3000,
      },
    ]);
  });

  it("dim.set (mueve muros y deshace la geometría)", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 2000), thickness: 150 },
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "wall_end", wall_id: "w1", end: "a" },
        to: { kind: "wall_end", wall_id: "w1", end: "b" },
      },
    ]);
    assertRoundTrip(doc, [{ op: "dim.set", id: "d1", value: 3400, anchor: "from" }]);
  });

  it("dim.delete", () => {
    const doc = build([
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "point", at: pt(0, 0) },
        to: { kind: "point", at: pt(900, 0) },
      },
    ]);
    assertRoundTrip(doc, [{ op: "dim.delete", id: "d1" }]);
  });

  it("note.add", () => {
    assertRoundTrip(emptyDoc(), [
      { op: "note.add", position: pt(10, 10), text: "Confirmar medida", stroke_ids: ["t1"] },
    ]);
  });

  it("note.delete", () => {
    const doc = build([{ op: "note.add", id: "n1", position: pt(10, 10), text: "x" }]);
    assertRoundTrip(doc, [{ op: "note.delete", id: "n1" }]);
  });
});

describe("invert: propiedades adicionales", () => {
  it("un lote mixto (varias operaciones) también se deshace", () => {
    assertRoundTrip(corridorDoc(), [
      { op: "wall.add", a: pt(4000, 0), b: pt(4000, 2000), thickness: 150 },
      { op: "opening.delete", id: "o1" },
      { op: "wall.move", id: "w1", delta: { x: 0, y: 150 } },
      { op: "note.add", position: pt(0, 0), text: "nota" },
    ]);
  });

  it("deshacer y rehacer un wall.add sin id da el mismo id (w1)", () => {
    const doc = emptyDoc();
    const op: Op = { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 };
    const added = build([op], doc);
    expect(added.walls.w1).toBeDefined();
    const inverse = invert(doc, [op]);
    expect(inverse.ok).toBe(true);
    if (!inverse.ok) return;
    const undone = apply(added, inverse.value);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(canonicalJson(undone.value)).toBe(canonicalJson(doc));
    const redone = build([op], undone.value);
    expect(Object.keys(redone.walls)).toEqual(["w1"]);
  });

  it("un lote vacío produce un lote inverso vacío", () => {
    const doc = corridorDoc();
    const token = invert(doc, []);
    expect(token.ok).toBe(true);
    if (!token.ok) return;
    const restored = apply(doc, token.value);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
  });

  it("propaga el error si las operaciones no se pueden aplicar", () => {
    const result = invert(corridorDoc(), [{ op: "wall.delete", id: "wX" }]);
    expect(result.ok).toBe(false);
  });
});
