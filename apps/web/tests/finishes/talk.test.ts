import type { Command } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { followUp, lastFinish, turnsOf } from "../../lib/finishes/talk.ts";

const options = [
  { label: "Porcelanato gris claro 60 × 60" },
  { label: "Epóxico gris claro" },
  { label: "Microcemento gris claro" },
];
const told = (id: string, said: string, understood: string, commands: Command[] = []) => ({
  id,
  said,
  reply: { understood, outcome: "accepted", details: { order: { commands } } },
});
const floor: Command = {
  verb: "raw",
  ops: [{ op: "finish.set", target: "*:floor", finish: { material: "porcelanato" } }],
};

describe("respuestas cortas", () => {
  it("«Ok» con varias opciones pregunta cuál, y con una sola la toma", () => {
    expect(followUp("Ok", options, false)).toEqual({ kind: "which" });
    expect(followUp("Ok", options.slice(0, 1), false)).toEqual({ kind: "choose", index: 0 });
  });

  it.each([
    ["la primera", 0],
    ["el segundo", 1],
    ["la última", 2],
    ["epóxico", 1],
    ["el microcemento", 2],
  ])("«%s» elige esa", (said, index) => {
    expect(followUp(said, options, false)).toEqual({ kind: "choose", index });
  });

  it("algo que calza con varias, o que dice algo más, no elige", () => {
    expect(followUp("gris claro", options, false)).toBeNull();
    expect(followUp("epóxico verde", options, false)).toBeNull();
  });

  it.each(["No aparece", "no se ve", "no pasó nada", "sigue igual", "No lo veo"])(
    "«%s» dice que no ve el cambio",
    (said) => {
      expect(followUp(said, [], true)).toEqual({ kind: "unseen" });
    },
  );

  it("«Ok» acepta lo propuesto, y sin nada propuesto no es un error", () => {
    expect(followUp("Ok", [], true)).toEqual({ kind: "accept" });
    expect(followUp("Ok", [], false)).toEqual({ kind: "nothing" });
  });

  it("una orden no es una respuesta corta", () => {
    expect(followUp("ponga porcelanato gris", [], false)).toBeNull();
    expect(followUp("no, que sea el formato 20x20", [], true)).toBeNull();
  });
});

describe("la conversación reciente", () => {
  const messages = [told("m1", "croquis", "Leí el plano."), told("m2", "piso", "Listo.", [floor])];

  it("sabe dónde quedó la última terminación, y la olvida si después cambió otra cosa", () => {
    expect(lastFinish(messages)).toEqual(["*:floor"]);
    expect(lastFinish([...messages, told("m3", "corre la puerta", "Hecho.")])).toEqual([]);
  });

  it("va en orden, con lo que solo se contestó en la pantalla y sus opciones", () => {
    const asides = [{ after: "m1", said: "gris", answer: "¿Cuál?", options }];
    expect(turnsOf(messages, asides).map(({ said }) => said)).toEqual(["croquis", "gris", "piso"]);
    expect(turnsOf(messages, asides)[1]?.options).toHaveLength(3);
  });
});
