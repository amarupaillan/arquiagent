import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Op } from "@arquiagent/ops-schema";
import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { photoPage } from "../evals/sketch/draw";
import { SKETCHES } from "../evals/sketch/plans";
import { type Reading, scoreReading } from "../evals/sketch/score";
import { readMm, type Truth, truthDoc, truthOf } from "../evals/sketch/spec";

const truthNamed = (id: string): Truth => {
  const spec = SKETCHES.find((sketch) => sketch.id.startsWith(id));
  if (!spec) throw new Error(`no existe ${id}`);
  return truthOf(spec);
};

const docOf = (ops: Op[]): Doc => {
  const result = apply(emptyDoc(), ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

/** Una lectura perfecta: el plano verdadero, todos los números y la trampa preguntada. */
const perfect = (truth: Truth, over: Partial<Reading> = {}): Reading => {
  const doc = truthDoc(truth);
  truth.names.forEach((text, index) => {
    doc.notes[`n${index}`] = { id: `n${index}`, text, position: { x: 0, y: 0 }, stroke_ids: [] };
  });
  return {
    doc,
    measurements: truth.numbers
      .filter((number) => number.state === "clear" || number.state === "contradicts")
      .map((number) => ({
        text: number.text,
        mm: number.mm,
        what: "algo",
        sure: true,
        fits: true,
        target: { kind: "other" as const },
        check: { status: "ok" as const, actual: number.mm },
      })),
    assumptions: [],
    questions: truth.trap ? [{ text: `¿${truth.trap.about[0]}?`, options: [] }] : [],
    warnings: [],
    ...over,
  };
};

/** El mismo plano con una operación cambiada. */
const changed = (truth: Truth, id: string, patch: object): Doc =>
  docOf(truth.ops.map((op) => ("id" in op && op.id === id ? ({ ...op, ...patch } as Op) : op)));

describe("croquis de respuesta conocida", () => {
  it("son 24, en dos mitades iguales, y un tercio va casi sin explicación", () => {
    expect(SKETCHES).toHaveLength(24);
    expect(SKETCHES.filter((sketch) => sketch.half === "held")).toHaveLength(12);
    const short = SKETCHES.filter((sketch) => sketch.said.length < 30);
    expect(short.length).toBeGreaterThanOrEqual(8);
  });

  it.each(SKETCHES.map((sketch) => [sketch.id, sketch] as const))(
    "%s: cada número escrito dice lo que mide el plano",
    (_, sketch) => {
      const written = [
        ...(sketch.chains ?? []).flatMap((chain) => chain.parts),
        ...(sketch.dims ?? []),
      ];
      for (const item of written) {
        const read = readMm(item.text.replace("P. ", ""));
        if (item.contradicts) expect(read).not.toBe(item.mm);
        else expect(read).toBe(item.mm);
      }
    },
  );

  it.each(SKETCHES.map((sketch) => [sketch.id, sketch] as const))(
    "%s: la verdad guardada es la del croquis",
    (id, sketch) => {
      const saved = readFileSync(join(import.meta.dirname, `../evals/sketch/truth/${id}.json`));
      expect(JSON.parse(saved.toString())).toEqual(truthOf(sketch));
    },
  );

  it("el mismo croquis sale siempre igual", () => {
    const [sketch] = SKETCHES;
    expect(photoPage(sketch!)).toBe(photoPage(sketch!));
  });
});

describe("nota de una lectura", () => {
  it.each(SKETCHES.map((sketch) => [sketch.id, truthOf(sketch)] as const))(
    "%s: la respuesta verdadera saca nota completa",
    (_, truth) => {
      const score = scoreReading(truth, perfect(truth));
      expect(score.issues).toEqual([]);
      expect(score).toMatchObject({ right: true, silent: 0, needlessQuestions: [], unlisted: [] });
    },
  );

  it("da lo mismo el sentido de los muros, partirlos en dos o correr el origen", () => {
    const truth = truthNamed("a01");
    const at = (x: number, y: number) => ({ x: x + 900, y: y - 400 });
    const wall = (id: string, a: object, b: object) =>
      ({ op: "wall.add", id, a, b, thickness: 150, kind: "existing" }) as Op;
    const doc = docOf([
      // Arriba, partido en dos; abajo, de derecha a izquierda.
      wall("w1", at(-75, -75), at(4000, -75)),
      wall("w2", at(4000, -75), at(5275, -75)),
      wall("w3", at(5275, -75), at(5275, 3875)),
      wall("w4", at(5275, 3875), at(-75, 3875)),
      wall("w5", at(-75, 3875), at(-75, -75)),
      { op: "opening.add", id: "v1", wall_id: "w1", offset: 1575, width: 2000, type: "window" },
      {
        op: "opening.add",
        id: "p1",
        wall_id: "w4",
        offset: 5275 - 1500,
        width: 900,
        type: "door",
        hinge: "end",
        swing: "left",
      },
      { op: "note.add", id: "n1", text: "Cocina", position: at(2000, 2000), stroke_ids: [] },
    ] as Op[]);
    const score = scoreReading(truth, perfect(truth, { doc }));
    expect(score.issues).toEqual([]);
  });

  it("un tabique que llega a la cara del muro es el mismo tabique", () => {
    const truth = truthNamed("a08");
    const doc = changed(truth, "w5", { a: { x: 3050, y: 0 }, b: { x: 3050, y: 4000 } });
    expect(scoreReading(truth, perfect(truth, { doc })).issues).toEqual([]);
  });

  it("un muro corrido es un error callado, salvo que se avise", () => {
    const truth = truthNamed("a08");
    const doc = changed(truth, "w5", { a: { x: 3250, y: -75 }, b: { x: 3250, y: 4075 } });
    expect(scoreReading(truth, perfect(truth, { doc }))).toMatchObject({ right: false, silent: 1 });
    const warnings = [
      "La medida «3,00» (largo del muro de abajo) no calza: en el plano da 3,20 m.",
    ];
    expect(scoreReading(truth, perfect(truth, { doc, warnings }))).toMatchObject({
      right: false,
      silent: 0,
    });
  });

  it("decir que un número no se pudo comprobar no es avisar que está mal", () => {
    const truth = truthNamed("b06");
    const doc = changed(truth, "k1", { path: [{ x: 3150, y: 2750 }] });
    const warnings = ["No pude comprobar en el plano: «3,00» (del muro izquierdo al pilar)."];
    expect(scoreReading(truth, perfect(truth, { doc, warnings })).silent).toBe(1);
  });

  it("un supuesto sobre el espesor no avisa un muro mal puesto", () => {
    const truth = truthNamed("a08");
    const doc = changed(truth, "w5", { a: { x: 3250, y: -75 }, b: { x: 3250, y: 4075 } });
    const assumptions = ["Los muros de afuera son de 15 cm de espesor."];
    expect(scoreReading(truth, perfect(truth, { doc, assumptions })).silent).toBe(1);
  });

  it("nota una puerta corrida, angosta o que abre al otro lado", () => {
    const truth = truthNamed("b01");
    const kinds = (patch: object) =>
      scoreReading(truth, perfect(truth, { doc: changed(truth, "p1", patch) })).issues.map(
        (issue) => issue.kind,
      );
    expect(kinds({ offset: 2275 })).toEqual(["opening"]);
    expect(kinds({ offset: 2195 })).toEqual([]);
    expect(kinds({ width: 800 })).toEqual(["opening"]);
    expect(kinds({ swing: "left" })).toEqual(["swing"]);
    expect(kinds({ hinge: "start" })).toEqual(["swing"]);
    expect(kinds({ wall_id: "w2" })).toContain("opening");
  });

  it("nota un muro que se bota y quedó como existente", () => {
    const truth = truthNamed("a08");
    const doc = changed(truth, "w5", { kind: "existing" });
    expect(scoreReading(truth, perfect(truth, { doc })).issues[0]).toMatchObject({
      kind: "demolish",
      flagged: false,
    });
  });

  it("nota equipos, pilares y cenefas mal puestos, que faltan o que sobran", () => {
    const kinds = (id: string, piece: string, patch: object) => {
      const truth = truthNamed(id);
      return scoreReading(truth, perfect(truth, { doc: changed(truth, piece, patch) })).issues.map(
        (issue) => issue.kind,
      );
    };
    expect(kinds("b01", "e1", { footprint: { w: 2400, d: 600 } })).toEqual(["equipment"]);
    expect(kinds("b06", "k1", { path: [{ x: 3400, y: 2600 }] })).toEqual(["element"]);
    expect(kinds("b07", "s1", { drop: 200 })).toEqual(["soffit"]);
    const truth = truthNamed("b06");
    const without = docOf(truth.ops.filter((op) => op.op !== "element.add"));
    expect(scoreReading(truth, perfect(truth, { doc: without })).issues[0]?.detail).toContain(
      "falta: pilar",
    );
    const hood = {
      op: "equipment.place",
      id: "e9",
      label: "campana",
      footprint: { w: 1000, d: 800 },
      position: { x: 1000, y: 1000 },
      rotation: 0,
    } as Op;
    const doc = docOf([...truth.ops, hood]);
    expect(scoreReading(truth, perfect(truth, { doc })).issues[0]?.detail).toBe("sobra: campana");
  });

  it("una trampa sin aviso es un error callado", () => {
    const truth = truthNamed("a09");
    expect(scoreReading(truth, perfect(truth, { questions: [] }))).toMatchObject({
      right: false,
      silent: 1,
    });
  });

  it("cuenta las preguntas de más y los números que no listó", () => {
    const truth = truthNamed("a01");
    const reading = perfect(truth, {
      questions: [{ text: "¿De qué color es el piso?", options: [] }],
      measurements: perfect(truth).measurements.slice(1),
    });
    expect(scoreReading(truth, reading)).toMatchObject({
      right: true,
      needlessQuestions: ["¿De qué color es el piso?"],
      unlisted: ["1,50"],
    });
  });

  it("nota si usó un número tachado", () => {
    const truth = truthNamed("a02");
    const reading = perfect(truth);
    const [first] = reading.measurements;
    reading.measurements.push({ ...first!, text: "3,60", mm: 3600 });
    expect(scoreReading(truth, reading).issues[0]?.kind).toBe("crossed-out");
  });

  it("un plano sin muros está mal aunque pregunte, si el croquis se entendía", () => {
    const truth = truthNamed("a01");
    expect(scoreReading(truth, perfect(truth, { doc: emptyDoc() })).right).toBe(false);
  });
});
