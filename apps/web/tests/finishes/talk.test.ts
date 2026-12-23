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

  it.each(["no epóxico", "epóxico no", "ni microcemento", "no, la primera no"])(
    "«%s» no elige la que descarta",
    (said) => {
      expect(followUp(said, options, false)).toBeNull();
    },
  );
  it("«no a la pieza entera» no la pone entera", () => {
    expect(followUp("no a la pieza entera", [{ label: "A la pieza entera" }], false)).toBeNull();
  });
  it.each(["no", "ninguna", "no, gracias"])("«%s» deja todo como está", (said) => {
    expect(followUp(said, options, false)).toEqual({ kind: "none" });
  });

  it.each([
    "no cambia el piso, ponga cerámica roja",
    "no se nota la junta, más ancha",
    "el piso no se ve bien, más claro",
    "¿dónde está la puerta?",
  ])("«%s» es algo más que no verlo", (said) => {
    expect(followUp(said, [], true)).toBeNull();
  });
  it.each(["el piso no cambió", "todavía no se ve nada", "no aparece en la maqueta"])(
    "«%s» también dice que no lo ve",
    (said) => {
      expect(followUp(said, [], true)).toEqual({ kind: "unseen" });
    },
  );

  it.each(["Gracias", "ya", "claro", "ya, gracias"])("«%s» no aprueba nada", (said) => {
    expect(followUp(said, [], true)).toEqual({ kind: "waiting" });
    expect(followUp(said, options.slice(0, 1), false)).toEqual({ kind: "which" });
  });
  it("«ok, gracias» sí", () => {
    expect(followUp("ok, gracias", [], true)).toEqual({ kind: "accept" });
  });

  it("una orden no es una respuesta corta", () => {
    expect(followUp("ponga porcelanato gris", [], false)).toBeNull();
    expect(followUp("no, que sea el formato 20x20", [], true)).toBeNull();
  });
});

describe("la conversación reciente", () => {
  const messages = [told("m1", "croquis", "Leí el plano."), told("m2", "piso", "Listo.", [floor])];

  it("sabe dónde quedó la última terminación, y la olvida si después cambió otra cosa", () => {
    expect(lastFinish(messages, {})).toEqual(["*:floor"]);
    expect(lastFinish([...messages, told("m3", "corre la puerta", "Hecho.")], {})).toEqual([]);
  });

  it("una zona nueva se encuentra por su contorno", () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1000 },
    ];
    const finish = { material: "epoxico" };
    const added: Command = { verb: "raw", ops: [{ op: "zone.add", polygon, finish }] };
    const zones = { z4: { id: "z4", polygon, finish } };
    expect(lastFinish([told("m1", "zona", "Listo.", [added])], { zones })).toEqual(["z4"]);
  });

  it("va en orden, con lo que solo se contestó en la pantalla y sus opciones", () => {
    const asides = [{ after: "m1", said: "gris", answer: "¿Cuál?", options }];
    expect(turnsOf(messages, asides).map(({ said }) => said)).toEqual(["croquis", "gris", "piso"]);
    expect(turnsOf(messages, asides)[1]?.options).toHaveLength(3);
  });
});
