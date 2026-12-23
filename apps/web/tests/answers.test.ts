import { describe, expect, it } from "vitest";

import { answersOnly, answersOpen, openQuestion, startsNew } from "../components/plan/answers";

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
  const starts = (said: string, picked = false, asked = messages) => startsNew(said, asked, picked);

  it.each([
    "corre la puerta",
    "corre la puerta 50 cm a la derecha",
    "bota el muro",
    "agrega un muro a 1,50 del de la derecha",
    "corre el lavavajillas 20 cm a la derecha",
    "borra la silla",
    "elimina la barra",
    "agrega un basurero",
    "pon un wc",
    "falta una ventana en el muro del fondo",
    "quiero una ventana en el muro de la derecha",
    "necesito otra puerta",
    "ahora quiero correr la puerta",
    "traslada el horno",
    "la puerta córrela 20",
    "la puerta 50 cm a la derecha",
  ])("«%s» es un pedido nuevo, no la respuesta", (said) => {
    expect(starts(said)).toBe(true);
  });

  it("con la pieza elegida basta decir qué hacerle", () => {
    for (const said of ["córrela 50 cm a la derecha", "bótala", "córrela a la derecha"]) {
      expect([starts(said, true), starts(said)], said).toEqual([true, false]);
    }
  });

  it.each([
    "Hacia afuera",
    "hacia afuera.",
    "¿Hacia dónde abre la puerta? Hacia adentro.",
    "hacia la izquierda",
    "la puerta abre hacia la calle",
    "da a la calle",
    "sí",
    "50 a la derecha",
    "puerta corredera",
    "es una puerta corredera",
    "es una puerta giratoria",
    "Correcto, el mesón llega hasta la esquina",
    "sí, la medida es correcta",
    "la puerta corre hacia la izquierda",
    "la cocina está separada del comedor",
    "es un estante para botellas",
    "déjala así",
    "deja la puerta como está",
    "ya corrí la puerta",
  ])("«%s» sigue siendo la respuesta", (said) => {
    expect([starts(said), starts(said, true)]).toEqual([false, false]);
  });

  it("sin una pregunta abierta, todo es nuevo", () => {
    expect(starts("hacia afuera", false, [])).toBe(true);
  });
});
