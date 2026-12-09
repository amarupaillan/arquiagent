import { describe, expect, expectTypeOf, it } from "vitest";
import fc from "fast-check";

import type { Op } from "@arquiagent/ops-schema";

import {
  apply,
  canonicalJson,
  type Doc,
  emptyDoc,
  invert,
  type Result,
  type UndoToken,
} from "../src/index.ts";
import { build, corridorDoc, pt } from "./helpers.ts";

/** Único camino del consumidor: apply, invert y apply(token). Sin casts. */
function undoRoundTrip(doc: Doc, ops: Op[]): Doc {
  const after = apply(doc, ops);
  expect(after.ok).toBe(true);
  if (!after.ok) throw new Error(after.error.message);
  const undo = invert(doc, ops);
  expect(undo.ok).toBe(true);
  if (!undo.ok) throw new Error(undo.error.message);
  const restored = apply(after.value, undo.value);
  expect(restored.ok).toBe(true);
  if (!restored.ok) throw new Error(restored.error.message);
  expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
  return restored.value;
}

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

describe.each<Mode>(["automático", "explícito"])("snap determinista y exacto (ids %s)", (mode) => {
  const base = () =>
    build([wall(mode, "w1", pt(0, 0), pt(4000, 0)), wall(mode, "w2", pt(1000, 0), pt(1000, 3000))]);

  it("mover w1 +1000 une su extremo con el extremo previo de w2; deshacer devuelve todo exacto", () => {
    const before = base();
    const ops: Op[] = [{ op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } }];
    const after = build(ops, before);
    expect(after.walls.w1?.a).toEqual(pt(1000, 0));
    const restored = undoRoundTrip(before, ops);
    expect(restored.walls.w2).toEqual(before.walls.w2);
    expect(restored.walls.w1).toEqual(before.walls.w1);
  });

  it("caso inverso: un extremo unido se arrastra al mover; deshacer lo devuelve al punto exacto", () => {
    const before = build([
      wall(mode, "w1", pt(0, 0), pt(4000, 0)),
      wall(mode, "w2", pt(4000, 0), pt(4000, 3000)),
    ]);
    const restored = undoRoundTrip(before, [
      { op: "wall.move", id: "w1", delta: { x: -1000, y: 0 } },
    ]);
    expect(restored.walls.w2?.a).toEqual(pt(4000, 0));
  });
});

describe("seq: ausencia y presencia exactas", () => {
  it("un documento sin seq vuelve sin seq", () => {
    const before = emptyDoc();
    expect("seq" in before).toBe(false);
    const restored = undoRoundTrip(before, [
      { op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
    ]);
    expect("seq" in restored).toBe(false);
  });

  it("un documento con seq vacío explícito vuelve con seq {}", () => {
    const before: Doc = { ...emptyDoc(), seq: {} };
    const restored = undoRoundTrip(before, [
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150 },
    ]);
    expect("seq" in restored).toBe(true);
    expect(restored.seq).toEqual({});
  });

  it("un documento con seq poblado vuelve con el mismo seq", () => {
    const before = build([
      { op: "wall.add", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", a: pt(0, 3000), b: pt(4000, 3000), thickness: 150 },
    ]);
    expect(before.seq).toEqual({ w: 2 });
    const restored = undoRoundTrip(before, [
      { op: "wall.add", a: pt(0, 6000), b: pt(4000, 6000), thickness: 150 },
    ]);
    expect(restored.seq).toEqual({ w: 2 });
  });

  it("deshacer y rehacer un wall.add sin id da el mismo id", () => {
    const doc = emptyDoc();
    const ops: Op[] = [{ op: "wall.add", a: pt(0, 0), b: pt(1000, 0), thickness: 150 }];
    const added = apply(doc, ops);
    if (!added.ok) throw new Error("apply");
    const undo = invert(doc, ops);
    if (!undo.ok) throw new Error("invert");
    const undone = apply(added.value, undo.value);
    if (!undone.ok) throw new Error("undo");
    const redone = apply(undone.value, ops);
    if (!redone.ok) throw new Error("redo");
    expect(Object.keys(redone.value.walls)).toEqual(["w1"]);
  });
});

describe("efectos colaterales restaurados", () => {
  it("cotas, vanos, extremos vecinos, cenefas, equipos y notas vuelven exactos", () => {
    const before = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(1000, 0), b: pt(1000, 3000), thickness: 150 },
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "wall_end", wall_id: "w2", end: "a" },
        to: { kind: "wall_end", wall_id: "w1", end: "b" },
      },
      {
        op: "soffit.add",
        id: "s1",
        polygon: [pt(0, 500), pt(2000, 500), pt(2000, 900)],
        drop: 300,
      },
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(3000, 1500), rotation: 0 },
      { op: "note.add", id: "n1", position: pt(100, -200), text: "Revisar" },
    ]);
    const ops: Op[] = [
      { op: "wall.move", id: "w1", delta: { x: 1000, y: 0 } },
      { op: "equipment.remove", id: "e1" },
      { op: "soffit.delete", id: "s1" },
      { op: "note.delete", id: "n1" },
      { op: "dim.set", id: "d1", value: 2500, anchor: "from" },
    ];
    const restored = undoRoundTrip(before, ops);
    expect(restored.dimensions.d1).toEqual(before.dimensions.d1);
    expect(restored.openings.o1).toEqual(before.openings.o1);
    expect(restored.walls.w2).toEqual(before.walls.w2);
    expect(restored.soffits.s1).toEqual(before.soffits.s1);
    expect(restored.equipment.e1).toEqual(before.equipment.e1);
    expect(restored.notes.n1).toEqual(before.notes.n1);
  });
});

describe("tokens ligados a su estado posterior", () => {
  it("un token de otro documento falla con UNDO_STALE y no toca nada", () => {
    const docA = corridorDoc();
    const docB = build([{ op: "wall.add", id: "wB", a: pt(0, 0), b: pt(500, 0), thickness: 150 }]);
    const undoA = invert(docA, [{ op: "wall.delete", id: "w1" }]);
    if (!undoA.ok) throw new Error("invert");
    const result = apply(docB, undoA.value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNDO_STALE");
  });

  it("un token aplicado a un documento que cambió después falla con UNDO_STALE", () => {
    const doc = corridorDoc();
    const ops: Op[] = [{ op: "wall.move", id: "w1", delta: { x: 300, y: 0 } }];
    const after = apply(doc, ops);
    const undo = invert(doc, ops);
    if (!after.ok || !undo.ok) throw new Error("setup");
    const changed = apply(after.value, [{ op: "wall.move", id: "w1", delta: { x: 1, y: 0 } }]);
    if (!changed.ok) throw new Error("setup2");
    const result = apply(changed.value, undo.value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNDO_STALE");
  });

  it("un token sobre el documento posterior correcto restaura, aunque se use dos veces", () => {
    const doc = corridorDoc();
    const ops: Op[] = [{ op: "wall.move", id: "w1", delta: { x: 300, y: 0 } }];
    const after = apply(doc, ops);
    const undo = invert(doc, ops);
    if (!after.ok || !undo.ok) throw new Error("setup");
    const first = apply(after.value, undo.value);
    const second = apply(after.value, undo.value);
    expect(first).toEqual(second);
  });
});

describe("dimensión degenerada no bloquea la restauración", () => {
  it("una cota con extremos iguales que ya estaba en el documento vuelve exacta al deshacer su borrado", () => {
    const doc = emptyDoc();
    doc.dimensions.d1 = {
      id: "d1",
      from_ref: { kind: "point", at: pt(0, 0) },
      to_ref: { kind: "point", at: pt(0, 0) },
      offset: 500,
    };
    const restored = undoRoundTrip(doc, [{ op: "dim.delete", id: "d1" }]);
    expect(restored.dimensions.d1).toEqual(doc.dimensions.d1);
  });
});

describe("prueba de tipos del contrato público", () => {
  it("invert devuelve Result<UndoToken>, no Op[]", () => {
    expectTypeOf(invert).returns.toEqualTypeOf<Result<UndoToken>>();
    expectTypeOf<UndoToken>().not.toEqualTypeOf<Op[]>();
  });

  it("apply acepta el token sin cast", () => {
    const undo = invert(emptyDoc(), []);
    if (!undo.ok) throw new Error("invert");
    expectTypeOf(apply(emptyDoc(), undo.value)).toEqualTypeOf<Result<Doc>>();
  });

  it("apply sigue aceptando operaciones ordinarias", () => {
    expectTypeOf(
      apply(emptyDoc(), [{ op: "note.add", position: pt(0, 0), text: "x" }]),
    ).toEqualTypeOf<Result<Doc>>();
  });
});

describe("propiedad: deshacer exacto sobre muros con snap (semilla fija)", () => {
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

  it("para secuencias de wall.add/move/delete, cada paso aceptado se deshace con igualdad exacta", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), fc.boolean(), (steps, withSeq) => {
        let doc: Doc = withSeq ? { ...emptyDoc(), seq: {} } : emptyDoc();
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
          const after = apply(doc, [op]);
          if (!after.ok) continue;
          const undo = invert(doc, [op]);
          expect(undo.ok).toBe(true);
          if (!undo.ok) return false;
          const restored = apply(after.value, undo.value);
          expect(restored.ok).toBe(true);
          if (!restored.ok) return false;
          expect(canonicalJson(restored.value)).toBe(canonicalJson(doc));
          doc = after.value;
        }
        return true;
      }),
      { seed: 20261209, numRuns: 200 },
    );
  });
});
