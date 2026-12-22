import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { emptyScene, type SceneDoc } from "../src/scene.ts";
import { finishTalk, type Picked, pickedAt, targetAt } from "../src/talk/index.ts";
import { room } from "./room.ts";

const wall: Picked = { entity_id: "w1", entity_type: "wall", face: "left", spaces: ["r1"] };
const oven: Picked = { entity_id: "e1", entity_type: "equipment", spaces: ["r1"] };
const floor: Picked = { entity_id: "r1", entity_type: "floor", spaces: ["r1"] };
const tiles = "ceramica_blanca_20x20";
const say = (
  phrase: string,
  picked: Picked | undefined = wall,
  materials: SceneDoc["materials"] = {},
) =>
  finishTalk(phrase, {
    scene: { ...emptyScene("x"), materials },
    ...(picked ? { picked } : {}),
    space: "r1",
    facesOf: () => ["w1:left"],
  });
const set = (target: string, material: string, rest: object = {}) => ({
  op: "finish.set",
  target,
  finish: { material, ...rest },
});

describe("what was touched", () => {
  const plan: PlanDoc = room();
  const at = (part: string, face: "top" | "bottom", z: number) =>
    pickedAt(plan, { entity_id: "r1", part, face, point: { x: 3000, y: 2000, z } });

  it("tells the ceiling of a space from its floor, though they share the id", () => {
    expect(at("floor", "top", 0)?.entity_type).toBe("floor");
    expect(at("ceiling", "bottom", 2400)?.entity_type).toBe("ceiling");
    // Pieces of one ceiling around a zone, and a finger that says only the face.
    expect(at("ceiling~2", "bottom", 2400)?.entity_type).toBe("ceiling");
    const bare = { entity_id: "r1", face: "bottom" as const, point: { x: 3000, y: 2000, z: 2400 } };
    expect(pickedAt(plan, bare)?.entity_type).toBe("ceiling");
  });

  it("paints the ceiling and not the floor", () => {
    const picked = at("ceiling", "bottom", 2400);
    expect(picked && targetAt(picked)).toBe("r1:ceiling");
    expect(say("pintura gris grafito", picked)).toMatchObject({
      ops: [set("r1:ceiling", "pintura_gris_grafito")],
      said: "Pintura gris grafito en el cielo.",
    });
  });

  it("a ceiling the plan names keeps its own name", () => {
    const named: Picked = { entity_id: "c1", entity_type: "ceiling", spaces: ["r1"] };
    expect(targetAt(named)).toBe("c1");
  });
});

describe("the surface that is named", () => {
  it("does each one when two are named", () => {
    expect(say("piso de porcelanato gris y muros de cerámica blanca 20x20")).toMatchObject({
      kind: "ops",
      ops: [set("r1:floor", "porcelanato_gris_60x60"), set("r1:walls", tiles)],
    });
    expect(say("el piso y los muros de porcelanato gris")).toMatchObject({
      kind: "ops",
      ops: [set("r1:floor", "porcelanato_gris_60x60"), set("r1:walls", "porcelanato_gris_60x60")],
    });
    expect(say("cerámica blanca 20x20 en el piso y en los muros hasta 2,10")).toMatchObject({
      ops: [set("r1:floor", tiles), set("r1:walls", tiles, { up_to_z: 2100 })],
    });
  });

  it("asks when one of the two is not clear", () => {
    expect(say("piso de porcelanato gris y muros de cerámica blanca")).toMatchObject({
      kind: "question",
      options: [],
    });
  });

  it.each([
    [oven, "cerámica blanca 20x20 en el muro"],
    [floor, "cerámica blanca 20x20 en la pared"],
  ])("asks which wall when what is touched is not one", (picked, phrase) => {
    const answer = say(phrase, picked);
    expect(answer).toMatchObject({ kind: "question" });
    if (answer?.kind !== "question") return;
    expect(answer.options.map((o) => o.ops)).toEqual([[set("r1:walls", tiles)]]);
  });

  it("does not paint the wall that was left out", () => {
    for (const but of ["menos este", "excepto este", "salvo el de la puerta"]) {
      expect(say(`cerámica blanca 20x20 en todos los muros ${but}`)?.kind).toBe("question");
    }
  });

  it("«del piso al cielo» says how high and not where", () => {
    expect(say("pintura gris claro del piso al cielo")).toMatchObject({
      ops: [set("w1:left", "pintura_gris_claro")],
    });
  });

  it("the whole of this wall is this wall", () => {
    expect(say("cerámica blanca 20x20 en toda la pared")).toMatchObject({
      ops: [set("w1:left", tiles)],
    });
    expect(say("cerámica blanca 20x20 en todo")).toMatchObject({
      ops: [{ op: "finish.set", target: "r1:walls" }],
    });
  });
});

describe("heights without «hasta»", () => {
  it.each([
    ["cerámica blanca 20x20 a dos metros de altura", 2000],
    ["cerámica blanca 20x20 a 1,50", 1500],
    ["cerámica blanca 20x20 de 1,50 de alto", 1500],
    ["cerámica blanca 20x20 con una altura de 1,80", 1800],
    ["cerámica blanca 20x20 a metro y medio", 1500],
    ["cerámica blanca 20x20 desde el piso a 2,10", 2100],
  ])("%s", (phrase, up_to_z) => {
    expect(say(phrase)).toMatchObject({ kind: "ops", ops: [set("w1:left", tiles, { up_to_z })] });
  });

  it.each([
    "cerámica blanca 20x20 entre 0,90 y 1,50",
    "cerámica blanca 20x20 desde 0,90 hasta 1,50",
    "cerámica blanca 20x20 de 0,90 a 1,50",
  ])("says that it starts at the floor: %s", (phrase) => {
    const answer = say(phrase);
    expect(answer).toMatchObject({ kind: "question" });
    if (answer?.kind !== "question") return;
    expect(answer.options[0]?.ops).toEqual([set("w1:left", tiles, { up_to_z: 1500 })]);
  });

  it.each([
    "cerámica blanca 20x20 a 45 grados",
    "cerámica blanca 20x20",
    "pintura blanca a dos manos",
    "cerámica blanca 20x20 a tres paredes",
    "cerámica blanca 20x20 del piso al cielo",
  ])("this is not a height: %s", (phrase) => {
    const answer = say(phrase);
    expect(answer?.kind).toBe("ops");
    if (answer?.kind !== "ops") return;
    expect(JSON.stringify(answer.ops)).not.toContain("up_to_z");
  });
});

describe("take one off and put another", () => {
  const tiled = { "w1:left": { material: tiles } };
  it.each([
    "Saque la cerámica y ponga pintura blanca",
    "Quítele el azulejo y ponga pintura blanca",
    "saca la cerámica y pinta con pintura blanca",
    "sin cerámica, con pintura blanca",
  ])("%s", (phrase) => {
    expect(say(phrase, wall, tiled)).toMatchObject({
      kind: "ops",
      ops: [set("w1:left", "pintura_blanca")],
    });
  });

  it("keeps the surface said in the first half", () => {
    expect(say("saque la cerámica del piso y ponga porcelanato gris")).toMatchObject({
      ops: [set("r1:floor", "porcelanato_gris_60x60")],
    });
  });

  it("only takes off when nothing else is asked for", () => {
    expect(say("sácale la cerámica y déjalo así", wall, tiled)).toMatchObject({
      ops: [{ op: "finish.clear", target: "w1:left" }],
    });
  });
});

describe("two surfaces and a height", () => {
  it("the height goes only to the one it was said for", () => {
    expect(say("el piso y los muros de cerámica blanca 20x20 hasta 2,10")).toMatchObject({
      ops: [set("r1:floor", tiles), set("r1:walls", tiles, { up_to_z: 2100 })],
    });
  });
});
