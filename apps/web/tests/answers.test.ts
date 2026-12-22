import { describe, expect, it } from "vitest";

import { answersOnly } from "../components/plan/answers";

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
