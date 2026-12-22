import { describe, expect, it } from "vitest";

import { emptyScene, type SceneDoc } from "../src/scene.ts";
import { finishTalk, heightIn, type Picked } from "../src/talk/index.ts";

const wall: Picked = { entity_id: "w1", entity_type: "wall", face: "left", spaces: ["r1"] };
const scene = (materials: SceneDoc["materials"] = {}): SceneDoc => ({
  ...emptyScene("x"),
  materials,
});
const say = (phrase: string, picked: Picked | undefined = wall, doc = scene()) =>
  finishTalk(phrase, {
    scene: doc,
    ...(picked ? { picked } : {}),
    space: "r1",
    facesOf: () => ["w1:left"],
  });

describe("heights as people say them", () => {
  it.each([
    ["2,10", 2100],
    ["2.10 m", 2100],
    ["2 metros 10", 2100],
    ["210 cm", 2100],
    ["210", 2100],
    ["2100", 2100],
    ["dos metros diez", 2100],
    ["dos diez", 2100],
    ["dos metros", 2000],
    ["metro ochenta", 1800],
    ["un metro ochenta y cinco", 1850],
    ["metro y medio", 1500],
    ["noventa centímetros", 900],
    ["el cielo", undefined],
  ])("%s", (text, mm) => {
    expect(heightIn(text)).toBe(mm);
  });
});

describe("finishes as people ask for them", () => {
  it.each<[string, string, string, object]>([
    [
      "ponle cerámica blanca 30x60 hasta dos metros diez",
      "w1:left",
      "ceramica_blanca_30x60",
      { up_to_z: 2100 },
    ],
    ["todos los muros con azulejo metro verde", "r1:walls", "azulejo_metro_verde", {}],
    ["el piso de porcelanato gris", "r1:floor", "porcelanato_gris_60x60", {}],
    [
      "quiero el piso de porcelanato gris en diagonal",
      "r1:floor",
      "porcelanato_gris_60x60",
      { rotation: 45 },
    ],
    ["pintura gris grafito", "w1:left", "pintura_gris_grafito", {}],
    ["ponga cielo americano", "r1:ceiling", "cielo_americano_60x60", {}],
  ])("%s", (phrase, target, material, rest) => {
    const answer = say(phrase);
    expect(answer?.kind).toBe("ops");
    if (answer?.kind !== "ops") return;
    expect(answer.ops).toEqual([{ op: "finish.set", target, finish: { material, ...rest } }]);
  });

  it("asks when two finishes fit the same", () => {
    const answer = say("ponle cerámica blanca");
    expect(answer?.kind).toBe("question");
    if (answer?.kind !== "question") return;
    expect(answer.options.map((o) => o.label)).toEqual([
      "Cerámica blanca 20 × 20",
      "Cerámica blanca 30 × 60",
    ]);
  });

  it("asks where when nothing is touched", () => {
    expect(finishTalk("pintura gris grafito", { scene: scene() })).toMatchObject({
      kind: "question",
      options: [],
    });
  });

  it("takes a finish away", () => {
    const doc = scene({ "w1:left": { material: "ceramica_blanca_30x60" } });
    expect(say("sácale la cerámica", wall, doc)).toMatchObject({
      ops: [{ op: "finish.clear", target: "w1:left" }],
    });
  });

  it("a finish for every wall replaces the ones of single walls", () => {
    const doc = scene({
      "w1:left": { material: "pintura_gris_claro" },
      "w7:right": { material: "pintura_blanca" },
    });
    const answer = say("todos los muros con azulejo metro blanco", wall, doc);
    expect(answer).toMatchObject({
      ops: [
        { op: "finish.clear", target: "w1:left" },
        { op: "finish.set", target: "r1:walls" },
      ],
    });
  });

  it.each([
    "tírala a la esquina a 45 grados",
    "córrela 50 a la derecha",
    "bota este muro",
    "sube la cenefa blanca 10 centímetros",
    "ponle una campana de acero más grande acá en la esquina",
    "hola",
  ])("leaves this for the plan: %s", (phrase) => {
    expect(say(phrase)).toBeUndefined();
  });
});
