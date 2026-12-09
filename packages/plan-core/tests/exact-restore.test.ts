import type { Op } from "@arquiagent/ops-schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { applyInternal } from "../src/apply.ts";
import { apply, canonicalJson, type Doc, emptyDoc, invert } from "../src/index.ts";
import { build, pt } from "./helpers.ts";

/** apply + invert + applyInternal: el resultado debe ser el documento original, byte a byte. */
function expectExactRoundTrip(doc: Doc, ops: Op[]): Doc {
  const applied = apply(doc, ops);
  expect(applied.ok).toBe(true);
  if (!applied.ok) throw new Error(applied.error.message);
  const inverse = invert(doc, ops);
  expect(inverse.ok).toBe(true);
  if (!inverse.ok) throw new Error(inverse.error.message);
  const restored = applyInternal(applied.value, inverse.value);
  expect(restored.ok).toBe(true);
  if (!restored.ok) throw new Error(restored.error.message);
  expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
  return restored.value;
}

/** Modo de ids: automático (sin `id`, se usa el contador) o explícito (se pasa `id`). */
type Mode = "automático" | "explícito";
const wall = (
  mode: Mode,
  id: string,
  a: { x: number; y: number },
  b: { x: number; y: number },
): Op =>
  mode === "automático"
    ? { op: "wall.add", a, b, thickness: 150 }
    : { op: "wall.add", id, a, b, thickness: 150 };

describe.each<Mode>(["automático", "explícito"])("restauración exacta (ids %s)", (mode) => {
  // w1 (0,0)-(4000,0); w2 con extremo en (1000,0) sin unirse antes.
  const separated = (): Doc =>
    build([wall(mode, "w1", pt(0, 0), pt(4000, 0)), wall(mode, "w2", pt(1000, 0), pt(1000, 3000))]);

  it("mover w1 con delta (1000,0) une el extremo de w1 con w2; invert devuelve w2 exacto", () => {
    const before = separated();
    expect(before.walls.w2?.a).toEqual(pt(1000, 0));
    const ops: Op[] = [{ op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } }];
    const moved = build(ops, before);
    // El extremo de w1 se une al de w2 (snap a distancia cero).
    expect(moved.walls.w1?.a).toEqual(pt(1000, 0));
    expect(moved.walls.w2?.a).toEqual(pt(1000, 0));
    const restored = expectExactRoundTrip(before, ops);
    expect(restored.walls.w2).toEqual(before.walls.w2);
  });

  it("caso inverso: w2 unido a w1; mover w1 con delta (-1000,0) arrastra a w2 y la inversa lo devuelve al punto exacto", () => {
    const before = build([
      wall(mode, "w1", pt(0, 0), pt(4000, 0)),
      wall(mode, "w2", pt(4000, 0), pt(4000, 3000)),
    ]);
    const ops: Op[] = [{ op: "wall.move", id: "w1", delta: { x: -1000, y: 0 } }];
    const moved = build(ops, before);
    expect(moved.walls.w2?.a).toEqual(pt(3000, 0));
    const restored = expectExactRoundTrip(before, ops);
    expect(restored.walls.w2?.a).toEqual(pt(4000, 0));
  });

  it("restaura las referencias de cotas que apuntan a extremos afectados", () => {
    const before = build([
      wall(mode, "w1", pt(0, 0), pt(4000, 0)),
      wall(mode, "w2", pt(1000, 0), pt(1000, 3000)),
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "wall_end", wall_id: "w2", end: "a" },
        to: { kind: "wall_end", wall_id: "w1", end: "b" },
      },
    ]);
    const restored = expectExactRoundTrip(before, [
      { op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } },
    ]);
    expect(restored.dimensions.d1).toEqual(before.dimensions.d1);
  });

  it("restaura vanos de muros afectados", () => {
    const before = build([
      wall(mode, "w1", pt(0, 0), pt(4000, 0)),
      wall(mode, "w2", pt(1000, 0), pt(1000, 3000)),
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
    ]);
    const restored = expectExactRoundTrip(before, [
      { op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } },
    ]);
    expect(restored.openings.o1).toEqual(before.openings.o1);
  });

  it("un documento sin seq vuelve sin seq (igualdad exacta)", () => {
    const before = emptyDoc();
    expect("seq" in before).toBe(false);
    const restored = expectExactRoundTrip(before, [wall(mode, "w1", pt(0, 0), pt(1000, 0))]);
    expect("seq" in restored).toBe(false);
  });

  it("un documento con seq vuelve con el mismo seq", () => {
    const before = build([
      wall(mode, "w1", pt(0, 0), pt(4000, 0)),
      wall(mode, "w2", pt(1000, 0), pt(1000, 3000)),
    ]);
    const restored = expectExactRoundTrip(before, [
      { op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } },
    ]);
    expect(restored.seq).toEqual(before.seq);
  });
});

describe("política de seq", () => {
  it("sin ids automáticos no se crea seq", () => {
    const doc = build([{ op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }]);
    expect("seq" in doc).toBe(false);
  });

  it("con ids automáticos se crea seq y deshacer lo quita", () => {
    const doc = emptyDoc();
    const ops: Op[] = [{ op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }];
    const added = build(ops, doc);
    expect(added.seq).toEqual({ w: 1 });
    const restored = expectExactRoundTrip(doc, ops);
    expect("seq" in restored).toBe(false);
  });

  it("un documento con seq vacío explícito conserva seq vacío", () => {
    const doc: Doc = { ...emptyDoc(), seq: {} };
    const restored = expectExactRoundTrip(doc, [
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
    ]);
    expect(restored.seq).toEqual({});
  });

  it("la API pública rechaza seq.restore", () => {
    const result = apply(emptyDoc(), [{ op: "seq.restore", counters: null } as unknown as Op]);
    expect(result.ok).toBe(false);
  });

  it("applyInternal rechaza un prefijo de contador fuera del conjunto cerrado", () => {
    const result = applyInternal(emptyDoc(), [{ op: "seq.restore", counters: { zz: 1 } } as never]);
    expect(result.ok).toBe(false);
  });
});

describe("propiedad: inversa exacta con snap (ids automáticos)", () => {
  type Step = {
    kind: number;
    x: number;
    y: number;
    x2: number;
    y2: number;
    pick: number;
    dx: number;
    dy: number;
  };
  const coord = fc.oneof(
    fc.integer({ min: -2000, max: 4000 }),
    fc
      .tuple(fc.integer({ min: -4, max: 8 }), fc.integer({ min: -30, max: 30 }))
      .map(([c, j]) => c * 500 + j),
  );
  const stepArb: fc.Arbitrary<Step> = fc.record({
    kind: fc.integer({ min: 0, max: 2 }),
    x: coord,
    y: coord,
    x2: coord,
    y2: coord,
    pick: fc.nat(),
    dx: fc.integer({ min: -400, max: 400 }),
    dy: fc.integer({ min: -400, max: 400 }),
  });

  it("para secuencias aleatorias de wall.add/move/delete, invert restaura el documento exacto", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), fc.boolean(), (steps, startWithSeq) => {
        let doc: Doc = startWithSeq ? { ...emptyDoc(), seq: {} } : emptyDoc();
        for (const step of steps) {
          const ids = Object.keys(doc.walls).sort();
          const id = ids.length > 0 ? ids[step.pick % ids.length] : undefined;
          let op: Op | undefined;
          if (step.kind === 0 && !(step.x === step.x2 && step.y === step.y2)) {
            op = {
              op: "wall.add",
              a: { x: step.x, y: step.y },
              b: { x: step.x2, y: step.y2 },
              thickness: 150,
            };
          } else if (step.kind === 1 && id !== undefined) {
            op = { op: "wall.move", id, delta: { x: step.dx, y: step.dy } };
          } else if (step.kind === 2 && id !== undefined) {
            op = { op: "wall.delete", id };
          }
          if (op === undefined) continue;
          const result = apply(doc, [op]);
          if (!result.ok) continue;
          const inverse = invert(doc, [op]);
          expect(inverse.ok).toBe(true);
          if (!inverse.ok) return false;
          const restored = applyInternal(result.value, inverse.value);
          expect(restored.ok).toBe(true);
          if (!restored.ok) return false;
          expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
          doc = result.value;
        }
        return true;
      }),
      { seed: 20261209, numRuns: 200 },
    );
  });
});
