import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { emptyScene, type SceneDoc } from "../src/scene.ts";
import { type Picked } from "../src/talk/index.ts";
import { order } from "./talk-helpers.ts";
import { P, room } from "./room.ts";

const equipment = (id: string, label: string, x: number, extra: object = {}) => ({
  id,
  label,
  position: P(x, 500),
  footprint: { w: 800, d: 700 },
  height: 900,
  rotation: 0,
  mount: "floor",
  state: "new",
  ...extra,
});
const door = (id: string, at: number) => ({ id, wall_id: "w1", type: "door", at, width: 800 });
const plan = room({
  equipment: {
    e1: equipment("e1", "refrigerador 2 puertas", 600),
    e2: equipment("e2", "campana", 2000),
    e3: equipment("e3", "Mesón de trabajo", 3000),
    e4: equipment("e4", "mesón", 4000),
    e5: equipment("e5", "cocina 4 platos", 5000),
    e6: equipment("e6", "horno viejo", 5500, { state: "demolish" }),
  },
  openings: { d1: door("d1", 1000) },
  soffits: {
    s1: { id: "s1", polygon: [P(0, 0), P(900, 0), P(900, 900)], drop: 300, edge: [0, 1] },
  },
} as unknown as Partial<PlanDoc>);

const wall: Picked = { entity_id: "w1", entity_type: "wall", face: "left", spaces: ["r1"] };
const piece = (entity_id: string): Picked => ({ entity_id, entity_type: "equipment", spaces: [] });
const hood = piece("e2");
const say = (phrase: string, picked?: Picked, materials: SceneDoc["materials"] = {}) =>
  order(phrase, {
    scene: { ...emptyScene("x"), materials },
    plan,
    ...(picked ? { picked } : {}),
    space: "r1",
    facesOf: () => ["w1:left"],
  });
/** Every place that would change, whether it is done or offered. */
const places = (answer: ReturnType<typeof say>): string[] => {
  const ops =
    answer?.kind === "ops"
      ? answer.ops
      : answer?.kind === "question"
        ? answer.options.flatMap((option) => option.ops)
        : [];
  return [...new Set(ops.flatMap((op) => (op.target ? [op.target] : [])))];
};

describe("a piece that is named", () => {
  it.each<[string, Picked | undefined, string[]]>([
    ["el refrigerador es gris", hood, ["e1"]],
    ["el refrigerador es gris", wall, ["e1"]],
    ["el refrigerador es gris", undefined, ["e1"]],
    ["ponle acero inoxidable a la campana", piece("e1"), ["e2"]],
    ["la puerta del refrigerador es gris grafito", hood, ["e1/door"]],
    ["pinta la puerta de gris grafito", hood, ["d1"]],
    ["la cenefa va con pintura gris grafito", hood, ["s1"]],
    ["los mesones son de acero inoxidable", hood, ["e3", "e4"]],
    ["la cocina es de acero inoxidable", hood, ["e5"]],
    // The one that is touched, by its name or by none.
    ["la campana es de acero inoxidable", hood, ["e2"]],
    ["el mesón es de acero inoxidable", piece("e4"), ["e4"]],
    ["ponle pintura gris grafito", hood, ["e2"]],
    ["este equipo es gris grafito", hood, ["e2"]],
    // Named only to say where or like what.
    ["ponle acero inoxidable como el del refrigerador", hood, ["e2"]],
    ["pintura gris grafito en el muro de la campana", wall, ["w1:left"]],
    ["pintura gris grafito en los muros de la cocina", hood, ["r1:walls"]],
  ])("%s", (phrase, picked, expected) => {
    expect(places(say(phrase, picked))).toEqual(expected);
  });

  it("says which one it changed", () => {
    expect(say("el refrigerador es de acero inoxidable", hood)).toMatchObject({
      kind: "ops",
      said: expect.stringContaining("«refrigerador 2 puertas»"),
    });
  });

  it("asks which one when there are several", () => {
    expect(say("el mesón es de acero inoxidable", hood)).toMatchObject({
      kind: "question",
      text: "Hay 2 así. Toque la pieza que quiere y dígalo de nuevo.",
      options: [{ label: "En las 2" }],
    });
  });

  it("asks before using the touched one for a name that is not in the plan", () => {
    for (const phrase of [
      "la freidora es de acero inoxidable",
      "el horno es de acero inoxidable",
    ]) {
      expect(say(phrase, hood)).toMatchObject({
        kind: "question",
        text: "No encuentro esa pieza en el plano. ¿Es la que tocó?",
        options: [{ label: "Sí, esa", ops: [{ target: "e2" }] }],
      });
      expect(say(phrase, wall)).toMatchObject({ kind: "question", options: [] });
    }
  });

  it("takes one at a time", () => {
    const answer = say("la campana de acero inoxidable y el refrigerador gris grafito", wall);
    expect(answer).toMatchObject({ kind: "question", options: [] });
  });

  it("takes the finish off the one that is named", () => {
    const steel = { material: "acero_inoxidable" };
    expect(say("sácale la pintura al refrigerador", hood, { e1: steel, e2: steel })).toMatchObject({
      ops: [{ op: "finish.clear", target: "e1" }],
    });
  });
});

describe("change one thing for another", () => {
  it.each([
    "cambia la cocina por una de acero",
    "cambia la campana por una de acero inoxidable",
    "reemplaza el mesón de madera por uno de acero",
    "cámbiala por una de acero",
    "cambia esto por otro de acero",
  ])("is a new piece: %s", (phrase) => {
    expect(say(phrase, piece("e5"))).toBeUndefined();
  });

  it.each<[string, string[]]>([
    ["cambia la cerámica por pintura gris grafito", ["w1:left"]],
    ["cambia el acero por pintura gris grafito", ["w1:left"]],
    ["cámbialo por pintura gris grafito", ["w1:left"]],
    ["cambia esto por una pintura gris grafito", ["w1:left"]],
    ["cambia el piso por porcelanato gris", ["r1:floor"]],
    ["cambia el color de la puerta por gris grafito", ["d1"]],
  ])("is a finish: %s", (phrase, expected) => {
    expect(places(say(phrase, wall))).toEqual(expected);
  });
});
