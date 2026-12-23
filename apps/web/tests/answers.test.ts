import { describe, expect, it } from "vitest";

import { answersOnly, answersOpen, openQuestion, startsNew } from "../components/plan/answers";
import { kitchen, PLAN_VIEW } from "./understand/fixture";

const asked = [
  { text: "¿Está bien la puerta corrida hacia la derecha?", options: ["Sí", "No"] },
  { text: "¿El mesón llega hasta la esquina?", options: ["Sí", "No"] },
];

describe("answersOnly", () => {
  it("shows only the chosen option, not the question again", () => {
    expect(answersOnly("¿Está bien la puerta corrida hacia la derecha? Sí.", asked)).toEqual([
      "Sí.",
    ]);
  });

  it("handles several answers, one per line", () => {
    const said =
      "¿Está bien la puerta corrida hacia la derecha? No.\n¿El mesón llega hasta la esquina? Sí.";
    expect(answersOnly(said, asked)).toEqual(["No.", "Sí."]);
  });

  it("returns null for anything typed by hand", () => {
    expect(answersOnly("corre la puerta 50 cm", asked)).toBeNull();
    expect(answersOnly("¿Está bien la puerta corrida hacia la derecha? Sí.", [])).toBeNull();
  });
});

describe("openQuestion", () => {
  const reply = (outcome: "pending" | "accepted" | "undone" | "info", questions: unknown[]) => [
    { reply: { id: "p1", outcome, details: { questions } } },
  ];

  it("is the last reply when it asked something", () => {
    expect(openQuestion(reply("pending", asked))).toBe("p1");
    expect(openQuestion(reply("info", asked))).toBe("p1");
  });

  it("is null when nothing was asked, it was undone or there is no reply yet", () => {
    expect(openQuestion(reply("pending", []))).toBeNull();
    expect(openQuestion(reply("undone", asked))).toBeNull();
    expect(openQuestion([{ reply: null }])).toBeNull();
    expect(openQuestion([])).toBeNull();
  });

  it("stays open when the answer got no reply", () => {
    expect(openQuestion([...reply("pending", asked), { reply: null }])).toBe("p1");
  });
});

describe("answersOpen", () => {
  const messages = (outcome = "pending") => [
    { reply: { id: "n1", outcome, details: { questions: asked } } },
  ];
  it("tocar una opción, o escribirla igual, contesta la pregunta", () => {
    expect(answersOpen("¿El mesón llega hasta la esquina? Sí.", messages())).toBe(true);
    expect(answersOpen("sí", messages())).toBe(true);
  });
  it("otra cosa no la contesta, y sin pregunta abierta no hay nada que contestar", () => {
    expect(answersOpen("el piso de porcelanato gris", messages())).toBe(false);
    expect(answersOpen("sí", messages("undone"))).toBe(false);
    expect(answersOpen("sí", [])).toBe(false);
  });
});

describe("startsNew", () => {
  const swing = [
    { text: "¿Hacia dónde abre la puerta?", options: ["Hacia adentro", "Hacia afuera"] },
  ];
  const messages = [{ reply: { id: "n1", outcome: "pending", details: { questions: swing } } }];
  const starts = (said: string, picked: string[] = [], asked = messages) =>
    startsNew(said, asked, { doc: kitchen(), view: PLAN_VIEW, picked });

  it("una orden sobre una pieza que nombra es un pedido nuevo, no la respuesta", () => {
    for (const said of [
      "corre la puerta",
      "corre la puerta 50 cm a la derecha",
      "bota el muro",
      "agrega un muro a 1,50 del de la derecha",
    ]) {
      expect(starts(said), said).toBe(true);
    }
  });

  it("con la pieza elegida basta una orden completa", () => {
    expect(starts("córrela 50 cm a la derecha", ["e2"])).toBe(true);
    expect(starts("córrela 50 cm a la derecha")).toBe(false);
    expect(starts("córrela más", ["e2"])).toBe(false);
  });

  it("lo que responde sigue siendo la respuesta", () => {
    for (const said of [
      "Hacia afuera",
      "hacia afuera.",
      "¿Hacia dónde abre la puerta? Hacia adentro.",
      "hacia la izquierda",
      "la puerta abre hacia la calle",
      "sí",
      "50 a la derecha",
    ]) {
      expect(starts(said), said).toBe(false);
      expect(starts(said, ["e2"]), said).toBe(false);
    }
  });

  it("sin una pregunta abierta, todo es nuevo", () => {
    expect(starts("hacia afuera", [], [])).toBe(true);
  });
});
