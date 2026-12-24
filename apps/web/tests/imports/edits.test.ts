import type { Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { areaBetween, indexEnds, pathData, pathsNear } from "../../components/plan/import/snap";
import {
  blockedBy,
  checking,
  nameQuestions,
  naming,
  namingAll,
  noteAt,
  previewOf,
  removing,
  retyping,
  totalSize,
  typedLength,
  withProposedNames,
} from "../../components/plan/import/edits";
import { corrected, NO_CHANGES, toReview } from "../../lib/imports/changes";
import { reading } from "./fixture";

const ids = (ops: readonly Op[]) => ops.map((op) => ("id" in op ? op.id : op.op));

describe("correcciones", () => {
  it("quitar un muro se lleva sus vanos, y lo que dependía de él", () => {
    const base = reading();
    base.ops.push(
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "wall_end", wall_id: "w1", end: "a" },
        to: { kind: "wall_end", wall_id: "w2", end: "a" },
      },
      { op: "fact.set", key: "w1.thickness", fact: { source: "import", sure: "assumed" } },
    );
    const { ops, pieces } = corrected(base, removing(NO_CHANGES, "w1"));
    expect(ids(ops)).toEqual(["w2", "w3", "w4", "e1", "n1"]);
    expect(pieces.map((piece) => piece.id)).toEqual(["w2", "w3", "w4", "e1", "n1"]);
    expect(previewOf(base, removing(NO_CHANGES, "w1")).problem).toBeNull();
  });

  it("un equipo apoyado en lo que se quitó queda donde estaba, suelto", () => {
    const base = reading();
    base.ops = base.ops.map((op) =>
      op.op === "equipment.place"
        ? { ...op, attach: { to: { kind: "wall", wall_id: "w3" }, gap: 0 } }
        : op,
    );
    const preview = previewOf(base, removing(NO_CHANGES, "w3"));
    expect(preview.problem).toBeNull();
    expect(preview.doc.equipment.e1?.position).toEqual({ x: 2000, y: 3500 });
    expect(preview.doc.equipment.e1?.attach).toBeUndefined();
  });

  it("cambia el nombre de un equipo y de un recinto", () => {
    const changes = naming(naming(NO_CHANGES, "e1", " Cocina 4 platos "), "n1", "Cocina caliente");
    const { doc, pieces } = previewOf(reading(), changes);
    expect(doc.equipment.e1?.label).toBe("Cocina 4 platos");
    expect(doc.notes.n1?.text).toBe("Cocina caliente");
    expect(pieces.find((piece) => piece.id === "e1")?.name).toBe("Cocina 4 platos");
  });

  it("nombrar un código nombra a los que llevan el mismo y siguen por revisar", () => {
    const base = reading();
    const item = base.pieces.find((piece) => piece.id === "e1")!;
    const place = base.ops.find((op) => op.op === "equipment.place")!;
    const add = (id: string, clues: string[]) => {
      base.pieces.push({ ...item, id, clues });
      base.ops.push({ ...place, id });
    };
    item.clues = ["K23"];
    add("e2", ["K23"]);
    add("e3", ["K23", "K25"]);
    add("e4", ["K23"]);
    const before = naming(NO_CHANGES, "e4", "Carro");
    const { doubts } = previewOf(base, before);
    const { doc } = previewOf(base, namingAll(before, item, doubts, "Mesón"));
    const labels = ["e1", "e2", "e3", "e4"].map((id) => doc.equipment[id]?.label);
    expect(labels).toEqual(["Mesón", "Mesón", "Equipo", "Carro"]);
  });

  it("una puerta que era ventana pierde la hoja", () => {
    const { ops, pieces } = corrected(reading(), retyping(NO_CHANGES, "o1", "window"));
    const opening = ops.find((op) => op.op === "opening.add");
    expect(opening).toEqual({
      op: "opening.add",
      id: "o1",
      wall_id: "w1",
      offset: 1000,
      width: 900,
      type: "window",
    });
    expect(pieces.find((piece) => piece.id === "o1")?.kind).toBe("window");
  });

  it("no le cambia el nombre a un muro ni inventa piezas", () => {
    const changes = naming(naming(NO_CHANGES, "w1", "Horno"), "nadie", "Horno");
    expect(corrected(reading(), changes)).toEqual({
      ops: reading().ops,
      pieces: reading().pieces,
    });
  });

  it("lo dudoso queda marcado hasta que la persona lo mira", () => {
    expect(previewOf(reading(), NO_CHANGES).doc.facts["e1.label"]?.sure).toBe("assumed");
    const doubts = (changes: typeof NO_CHANGES) =>
      toReview(reading().pieces, changes).map((piece) => piece.id);
    expect(doubts(NO_CHANGES)).toEqual(["e1"]);
    const proposed = withProposedNames(NO_CHANGES, [{ id: "e1", name: "Cocina" }]);
    expect(doubts(proposed)).toEqual(["e1"]);
    expect(previewOf(reading(), proposed).doubts[0]).toMatchObject({
      name: "Cocina",
      why: "este nombre lo propuso la IA",
    });
    expect(doubts(checking(proposed, "e1"))).toEqual([]);
    expect(previewOf(reading(), checking(proposed, "e1")).doc.equipment.e1?.label).toBe("Cocina");
    expect(doubts(naming(NO_CHANGES, "e1", "Horno"))).toEqual([]);
  });

  it("la IA no pisa un nombre de la persona, y sin respuesta queda igual", () => {
    const own = naming(NO_CHANGES, "e1", "Horno");
    expect(withProposedNames(own, [{ id: "e1", name: "Cocina" }]).names).toEqual(own.names);
    expect(withProposedNames(NO_CHANGES, [{ id: "e1", name: null }]).names).toEqual([]);
  });
});

describe("la vista previa", () => {
  it("mide el total por fuera de los muros", () => {
    expect(totalSize(previewOf(reading(), NO_CHANGES).drawing)).toBe("4,15 × 3,15 m");
  });

  it("dice por qué no se puede crear", () => {
    const blocked = (value: ReturnType<typeof reading>, changes = NO_CHANGES, busy = false) =>
      blockedBy(value, changes, previewOf(value, changes), busy);
    expect(blocked(reading())).toBeNull();
    expect(blocked(reading(), NO_CHANGES, true)).toContain("Espere");
    expect(blockedBy(null, NO_CHANGES, null, false)).toContain("Todavía");
    const empty = { scale: null, ops: [], pieces: [], dims: [] };
    expect(blocked(reading({ status: "needs_scale", ...empty }))).toContain("Falta la escala");
    expect(blocked(reading({ status: "empty", ...empty }))).toContain("no hay un dibujo");
    const unsure = reading({ scale: { ...reading().scale!, sure: false } });
    expect(blocked(unsure)).toContain("confirmar la escala");
    expect(blocked(unsure, { ...NO_CHANGES, scale_ok: 10 })).toBeNull();
    // Confirmó otra escala: no vale para esta.
    expect(blocked(unsure, { ...NO_CHANGES, scale_ok: 20 })).toContain("confirmar la escala");
    expect(blocked(reading({ ops: [], pieces: [] }))).toContain("No encontré nada");
    const all = { ...NO_CHANGES, removed: reading().pieces.map((piece) => piece.id) };
    expect(blocked(reading(), all)).toContain("No queda nada");
    expect(blocked(reading({ ops: reading().ops.slice(1) }))).toContain("no calza");
  });

  it("pregunta solo por equipos dudosos con algún texto, y dice en qué recinto están", () => {
    expect(nameQuestions(previewOf(reading(), NO_CHANGES))).toEqual([
      { id: "e1", clues: ["COC-4Q"], w: 900, d: 700, room: "COCINA" },
    ]);
    const silent = reading();
    silent.pieces[5]!.clues = ["", "Equipo"];
    expect(nameQuestions(previewOf(silent, NO_CHANGES))).toEqual([]);
  });

  it("el nombre de un recinto se toca donde está escrito", () => {
    const { drawing } = previewOf(reading(), NO_CHANGES);
    const note = drawing.notes[0]!;
    expect(noteAt(drawing, note.at, 100)).toBe("n1");
    expect(noteAt(drawing, { x: note.at.x + 2000, y: note.at.y }, 100)).toBeNull();
  });

  it.each([
    ["3,20", 3200],
    ["3", 3000],
    ["12,5", 12500],
    ["320", 3200],
    ["90 cm", 900],
    ["hola", undefined],
  ])("la medida %s", (text, mm) => expect(typedLength(text)?.mm).toBe(mm));
});

describe("imán, lupa y zona", () => {
  const { trace } = reading();
  const ends = indexEnds(trace);

  it("agarra la punta más cercana, y solo si está cerca", () => {
    expect(ends.nearest({ x: 497, y: 104 }, 10)).toEqual({ x: 500, y: 100 });
    expect(ends.nearest({ x: 300, y: 104 }, 10)).toBeNull();
    // En el borde de una celda también encuentra.
    expect(ends.nearest({ x: 108, y: 100 }, 9)).toEqual({ x: 100, y: 100 });
  });

  it("encuentra lo mismo que comparando con todas", () => {
    const paths = Array.from({ length: 400 }, (_, i) => [
      (i * 37) % 600,
      (i * 53) % 500,
      (i * 91) % 600,
      (i * 17) % 500,
    ]);
    const index = indexEnds({ width: 600, height: 500, paths });
    const all = paths.flatMap(([a, b, c, d]) => [
      { x: a!, y: b! },
      { x: c!, y: d! },
    ]);
    for (let i = 0; i < 200; i += 1) {
      const at = { x: (i * 29.3) % 600, y: (i * 41.7) % 500 };
      const least = Math.min(...all.map((p) => Math.hypot(p.x - at.x, p.y - at.y)));
      const found = index.nearest(at, 12);
      if (least > 12) expect(found).toBeNull();
      else expect(Math.hypot(found!.x - at.x, found!.y - at.y)).toBeCloseTo(least);
    }
  });

  it("arma un solo trazo y la lupa trae solo lo cercano", () => {
    expect(pathData([[0, 0, 10, 0, 10, 5.123]])).toBe("M0 0L10 0L10 5.12");
    expect(pathsNear(trace.paths, { x: 300, y: 100 }, 20)).toEqual([[100, 100, 500, 100]]);
  });

  it("la zona no se sale de la hoja y un toque no cuenta", () => {
    const sheet = { width: 600, height: 500 };
    expect(areaBetween({ x: 700, y: 400 }, { x: 100, y: -20 }, sheet, 10)).toEqual([
      100, 0, 600, 400,
    ]);
    expect(areaBetween({ x: 100, y: 100 }, { x: 105, y: 300 }, sheet, 10)).toBeNull();
  });
});
