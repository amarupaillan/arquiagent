import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  answering,
  besideOf,
  doubtGroups,
  naming,
  previewOf,
  type Reply,
  suggestedNames,
} from "../../components/plan/import/edits";
import { closeTo } from "../../components/plan/import/preview-canvas";
import { QuestionCard } from "../../components/plan/import/questions";
import { openQuestions, questionKey } from "../../lib/imports/answers";
import { Changes, corrected, NO_CHANGES } from "../../lib/imports/changes";
import { detailsOf } from "../../lib/imports/tell";
import type { LooseText } from "../../lib/imports/contract";
import { reading } from "./fixture";

const micro: LooseText = {
  kind: "text",
  subject: "MICROONDAS",
  text: "¿A qué se refiere “MICROONDAS”?",
  at: [[200, 340]],
};
const hood: LooseText = {
  kind: "code",
  subject: "K200",
  text: "No encontré la pieza del código K200. ¿Cuál es?",
  at: [
    [250, 200],
    [400, 200],
  ],
};
const asked = () => reading({ questions: [micro, hood] });
const say = (question: LooseText, reply: Reply) => answering(NO_CHANGES, question, reply);

describe("respuestas a lo que el lector no supo unir", () => {
  it("un texto le da el nombre al equipo de al lado", () => {
    const base = asked();
    const [near] = besideOf(previewOf(base, NO_CHANGES), micro, 10);
    expect(near?.id).toBe("e1");
    const changes = say(micro, { as: "piece", ids: ["e1"] });
    const { doc, doubts, problem } = previewOf(base, changes);
    expect([doc.equipment.e1?.label, problem]).toEqual(["Microondas", null]);
    expect(doubts).toEqual([]);
    expect(openQuestions(base, changes)).toEqual([hood]);
  });

  it("lejos de todo equipo no ofrece ninguno, y un muro no recibe un texto", () => {
    const base = asked();
    expect(besideOf(previewOf(base, NO_CHANGES), hood, 10)).toEqual([]);
    const { ops } = corrected(base, say(micro, { as: "piece", ids: ["w1"] }));
    expect(ops).toEqual(base.ops);
  });

  it("un equipo que falta se pone en cada lugar, con su medida por revisar", () => {
    const { doc, doubts, problem } = previewOf(
      asked(),
      say(hood, { as: "missing", name: "Campana" }),
    );
    expect(problem).toBeNull();
    expect(doc.equipment["q2-1"]).toMatchObject({
      label: "Campana",
      position: { x: 2500, y: 2000 },
      footprint: { w: 600, d: 600 },
    });
    expect(doc.equipment["q2-2"]?.position).toEqual({ x: 4000, y: 2000 });
    expect(doubts.map((piece) => piece.id)).toEqual(["e1", "q2-1", "q2-2"]);
  });

  it("dejarlo escrito es una nota; no hace falta, nada", () => {
    const base = asked();
    expect(previewOf(base, say(micro, { as: "note" })).doc.notes["q1-1"]?.text).toBe("MICROONDAS");
    const none = say(micro, { as: "nothing" });
    expect(corrected(base, none)).toEqual({ ops: base.ops, pieces: base.pieces });
    expect(openQuestions(base, none)).toEqual([hood]);
  });

  it("un código se suma a las pistas y no borra el nombre que ya tenía", () => {
    const base = asked();
    const tied = say(hood, { as: "piece", ids: ["e1"] });
    const piece = previewOf(base, tied).pieces.find((item) => item.id === "e1");
    expect([piece?.name, piece?.clues[0]]).toEqual(["Equipo K200", "K200"]);
    const named = previewOf(base, naming(tied, "e1", "Campana mural"));
    expect(named.doc.equipment.e1?.label).toBe("Campana mural");
  });

  it("una sigla queda como está escrita", () => {
    const base = reading({ questions: [{ ...micro, subject: "CAM01" }] });
    const changes = answering(NO_CHANGES, base.questions[0]!, { as: "piece", ids: ["e1"] });
    expect(previewOf(base, changes).doc.equipment.e1?.label).toBe("CAM01");
  });

  it("lo contestado ya no va en los avisos de la propuesta; lo demás sí", () => {
    const base = asked();
    const told = (changes: Changes) =>
      detailsOf(base, [], openQuestions(base, changes)).warnings.join();
    expect(told(NO_CHANGES)).toMatch(/MICROONDAS.*K200/);
    expect(told(say(hood, { as: "nothing" }))).toContain("MICROONDAS");
    expect(told(say(hood, { as: "nothing" }))).not.toContain("K200");
  });

  it("contestar otra vez cambia la respuesta, y lo inventado se salta", () => {
    const base = asked();
    const twice = answering(say(micro, { as: "note" }), micro, { as: "nothing" });
    expect(twice.answers).toHaveLength(1);
    const odd = Changes.parse({ answers: [{ question: "text:OTRO", as: "note" }] });
    expect(corrected(base, odd).ops).toEqual(base.ops);
    expect(Changes.safeParse({ answers: [{ question: "x", as: "borrar" }] }).success).toBe(false);
  });

  it("los del mismo código se preguntan juntos, y se ofrece lo que ya dijo de ese número", () => {
    const item = reading().pieces.find((piece) => piece.id === "e1")!;
    const like = (id: string, code: string) => ({ ...item, id, clues: [code] });
    const pieces = [like("e1", "K23"), like("e2", "K23"), like("e3", "M23"), like("e4", "K5")];
    expect(doubtGroups(pieces).map(({ piece, count }) => [piece.id, count])).toEqual([
      ["e1", 2],
      ["e3", 1],
      ["e4", 1],
    ]);
    const changes = naming(NO_CHANGES, "e1", "Mesa con ruedas");
    expect(suggestedNames(["M23"], pieces, changes)[0]).toBe("Mesa con ruedas");
    expect(suggestedNames(["K5"], pieces, changes)[0]).toBe("Mesón");
  });

  it("cada pregunta se puede contestar de todas las formas, y siempre queda un plano válido", () => {
    const base = asked();
    const keys = new Set(base.questions.map(questionKey));
    expect(keys.size).toBe(base.questions.length);
    for (const question of base.questions) {
      for (const as of ["piece", "missing", "note", "nothing"] as const) {
        const changes = say(question, { as, ids: as === "piece" ? ["e1"] : [] });
        expect(Changes.safeParse(changes).success).toBe(true);
        expect(previewOf(base, changes).problem).toBeNull();
        expect(openQuestions(base, changes)).not.toContain(question);
      }
    }
  });

  it("se acerca hasta dejar al medio todos los lugares del texto", () => {
    const size = { width: 1000, height: 500 };
    const one = closeTo([[1000, 1000]], 10, "0 0 100000 50000", { size, max: 10 });
    expect(one.zoom).toBeGreaterThan(5);
    expect(one.rx).toBeCloseTo(0.1, 1);
    expect(one.ry).toBeCloseTo(0.2, 1);
    const far = closeTo(
      [
        [1000, 1000],
        [9000, 4000],
      ],
      10,
      "0 0 100000 50000",
      { size, max: 10 },
    );
    expect(far.zoom).toBeLessThan(1.5);
    expect(far.rx).toBeCloseTo(0.5, 2);
  });

  it("la pregunta muestra sus opciones; sin equipo cerca no lo ofrece", () => {
    const nothing = () => undefined;
    const html = (question: LooseText, beside = [reading().pieces[5]!]) =>
      renderToStaticMarkup(
        createElement(QuestionCard, {
          question,
          left: 2,
          beside,
          names: [],
          aiming: false,
          onAim: nothing,
          onAnswer: nothing,
          onLater: nothing,
          onClose: nothing,
        }),
      );
    expect(html(micro)).toContain("Es el equipo de al lado");
    expect(html(micro)).toContain("Dejarlo escrito en el plano");
    expect(html(hood, [])).not.toContain("al lado");
    expect(html(hood, [])).toContain("Está 2 veces");
  });
});
