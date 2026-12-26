import { describe, expect, it } from "vitest";

import {
  answering,
  checkingAll,
  codeQuestion,
  doubtGroups,
  namingAll,
  previewOf,
  undrawn,
  withListedNames,
} from "../../components/plan/import/edits";
import { apartFrom, openQuestions } from "../../lib/imports/answers";
import { type Changes, NO_CHANGES } from "../../lib/imports/changes";
import type { Reading } from "../../lib/imports/contract";
import { reading } from "./fixture";

/** Un plano que numera sus equipos: `drawn` con su dibujo y `loose` solo escritos, por número. */
function numbered(drawn: Record<string, number>, loose: Record<string, number> = {}): Reading {
  const base = reading();
  const item = base.pieces.find((piece) => piece.id === "e1")!;
  const place = base.ops.find((op) => op.op === "equipment.place")!;
  base.pieces = base.pieces.filter((piece) => piece.id !== "e1");
  base.ops = base.ops.filter((op) => op !== place);
  for (const [code, count] of Object.entries(drawn)) {
    for (let i = 1; i <= count; i++) {
      const id = `e${code}-${i}`;
      const name = `Equipo ${code}`;
      const why = `El plano dice ${code}, pero no trae el listado. ¿Qué es?`;
      base.pieces.push({ ...item, id, name, sure: "assumed", why, clues: [code] });
      const at = base.ops.length;
      const position = { x: 1500 * (at % 25), y: 1500 * Math.floor(at / 25) };
      base.ops.push({ ...place, id, label: name, position });
    }
  }
  base.questions = Object.entries(loose).map(([subject, count]) => ({
    kind: "code",
    subject,
    text: `No encontré la pieza del código ${subject}. ¿Cuál es?`,
    at: Array.from({ length: count }, (_, i): [number, number] => [100 + 20 * i, 100]),
  }));
  return base;
}

/** Todo lo que se le pregunta a la persona. */
function doubtsOf(base: Reading, changes: Changes): string[] {
  const { doubts, problem } = previewOf(base, changes);
  expect(problem).toBeNull();
  const open = openQuestions(base, changes);
  return [
    ...doubtGroups(doubts, open).map(
      ({ piece, count }) => codeQuestion(piece, count) ?? piece.name,
    ),
    ...apartFrom(open, doubts).map((question) => question.text),
  ];
}

const nameIt = (base: Reading, id: string, name: string, changes = NO_CHANGES): Changes => {
  const { pieces, doubts } = previewOf(base, changes);
  const piece = pieces.find((item) => item.id === id)!;
  return namingAll(changes, piece, doubts, name, openQuestions(base, changes));
};

describe("un plano con números en vez de nombres", () => {
  it("pregunta una vez por número, y no una por cada vez que aparece", () => {
    const base = numbered({ "10": 37, "7": 463, "3": 1 });
    expect(doubtsOf(base, NO_CHANGES).sort()).toEqual([
      "El 10 aparece 37 veces: ¿qué equipo es?",
      "El 3: ¿qué equipo es?",
      "El 7 aparece 463 veces: ¿qué equipo es?",
    ]);
  });

  it("una respuesta sirve para todos los de ese número y para ningún otro", () => {
    const base = numbered({ "10": 37, "7": 2 });
    const changes = nameIt(base, "e10-5", "Mesón");
    const labels = Object.values(previewOf(base, changes).doc.equipment).map((item) => item.label);
    expect(labels.filter((label) => label === "Mesón")).toHaveLength(37);
    expect(doubtsOf(base, changes)).toEqual(["El 7 aparece 2 veces: ¿qué equipo es?"]);
  });

  it("un número con y sin dibujo es una sola duda, y se contesta junta", () => {
    const base = numbered({ "10": 3 }, { "10": 2, "20": 4 });
    expect(doubtsOf(base, NO_CHANGES)).toEqual([
      "El 10 aparece 5 veces: ¿qué equipo es?",
      "No encontré la pieza del código 20. ¿Cuál es?",
    ]);
    const changes = nameIt(base, "e10-1", "Mesón");
    const { doc, doubts } = previewOf(base, changes);
    expect([doc.equipment["q1-1"]?.label, doc.equipment["q1-2"]?.label]).toEqual([
      "Mesón",
      "Mesón",
    ]);
    // La medida de esos dos la puso la app: sigue por revisar, y se da por buena de una vez.
    expect(doubts.map((piece) => piece.id)).toEqual(["q1-1", "q1-2"]);
    expect(doubtsOf(base, changes)).toHaveLength(2);
    expect(doubtsOf(base, checkingAll(changes, doubts[0]!, doubts))).toEqual([
      "No encontré la pieza del código 20. ¿Cuál es?",
    ]);
  });

  it("cambiar una pieza ya revisada no contesta por las demás", () => {
    const base = numbered({ "10": 2 }, { "10": 1 });
    const { pieces, doubts } = previewOf(base, NO_CHANGES);
    const one = checkingAll(
      NO_CHANGES,
      pieces.find((item) => item.id === "e10-1")!,
      [],
    );
    const changes = nameIt(base, "e10-1", "Carro", one);
    expect(changes.answers).toEqual([]);
    expect(undrawn(doubts[0]!, openQuestions(base, changes))?.at).toHaveLength(1);
  });

  it("el listado de la oficina, con números solos, nombra todos de una vez", () => {
    const base = numbered({ "10": 4, "7": 2 });
    const list = {
      items: [{ code: "10", name: "Mesón de trabajo" }],
      unclear: [],
      columns: [],
      details: [],
      photo: false,
    };
    const changes = withListedNames(base, NO_CHANGES, list);
    expect(changes.names).toHaveLength(4);
    expect(doubtsOf(base, changes)).toEqual(["El 7 aparece 2 veces: ¿qué equipo es?"]);
  });

  it("contestar que no hace falta no toca los que sí tienen dibujo", () => {
    const base = numbered({ "10": 2 }, { "10": 1 });
    const changes = answering(NO_CHANGES, base.questions[0]!, { as: "nothing" });
    expect(doubtsOf(base, changes)).toEqual(["El 10 aparece 2 veces: ¿qué equipo es?"]);
  });
});
