import { describe, expect, it } from "vitest";

import { answersOnly, answersOpen, openQuestion } from "../components/plan/answers";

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
