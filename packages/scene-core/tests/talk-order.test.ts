import type { Finish } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { colourNamed } from "../src/colours.ts";
import { sceneOf } from "../src/plan-scene.ts";
import type { Picked } from "../src/talk/finish.ts";
import { type FinishAnswer, finishOrder, type OrderTalk } from "../src/talk/order.ts";
import { P, room, wallOf } from "./room.ts";

const equipment = (id: string, label: string, x: number) => ({
  id,
  label,
  position: { x, y: 500 },
  footprint: { w: 1400, d: 700 },
  height: 900,
  rotation: 0,
  mount: "floor",
  state: "new",
});
/** Two rooms, side by side, with a counter and two sinks. */
const plan = (parts: Partial<PlanDoc> = {}): PlanDoc =>
  room({
    walls: { ...room().walls, w5: wallOf("w5", P(4000, 0), P(4000, 4000)) },
    spaces: {},
    equipment: {
      e1: equipment("e1", "Mesón de trabajo", 1000),
      e2: equipment("e2", "Lavafondos", 2800),
      e3: equipment("e3", "Lavamanos", 5000),
    } as unknown as PlanDoc["equipment"],
    ...parts,
  });

const hex = (name: string): string => colourNamed(name)?.hex ?? "";
const say = (phrase: string, talk: Partial<OrderTalk> = {}): FinishAnswer | undefined => {
  const doc = talk.plan ?? plan();
  return finishOrder(phrase, { plan: doc, scene: sceneOf(doc), space: "*", ...talk });
};
const set = (target: string, finish: Finish) => ({ op: "finish.set", target, finish });
const touching = (entity_id: string, entity_type: Picked["entity_type"]): Picked => ({
  entity_id,
  entity_type,
  spaces: entity_type === "floor" ? [entity_id] : [],
});
const TILE = { w: 200, h: 200 };

describe("the conversation of the 22nd of December", () => {
  const floor = { picked: touching("sp", "floor") };

  it("«Gris claro, pero con palmetas de 20x20» is a light grey porcelain floor of 20 by 20", () => {
    const answer = say("Gris claro, pero con palmetas de 20x20", floor);
    const finish = { material: "porcelanato", color: hex("gris claro"), tile: TILE };
    expect(answer).toMatchObject({ kind: "ops", ops: [set("sp:floor", finish)] });
    expect((answer as unknown as { said: string }).said).toBe(
      "Porcelanato gris claro 20 × 20 en el piso.",
    );
  });

  it("without touching anything it asks where, with something to choose", () => {
    const answer = say("Gris claro, pero con palmetas de 20x20");
    expect(answer).toMatchObject({
      kind: "question",
      options: [{ label: "En el piso" }, { label: "En los muros" }],
    });
  });

  it("«Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20.»", () => {
    const finish = { material: "porcelanato", color: hex("gris oscuro"), tile: TILE };
    expect(say("Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20.")).toEqual({
      kind: "ops",
      ops: [set("*:floor", finish)],
      said: "Porcelanato gris oscuro 20 × 20 en el piso.",
    });
  });

  it("«No, que sea el formato 20x20» changes only the size of the last one", () => {
    const before = { material: "porcelanato", color: hex("gris oscuro") };
    const doc = plan({ finishes: { "*:floor": before } });
    const answer = say("No, que sea el formato 20x20", { plan: doc, last: ["*:floor"] });
    expect(answer).toMatchObject({
      kind: "ops",
      ops: [set("*:floor", { ...before, tile: TILE })],
    });
  });

  it("and says so when it was already like that", () => {
    const doc = plan({ finishes: { "*:floor": { material: "porcelanato", tile: TILE } } });
    expect(say("No, 20x20", { plan: doc, last: ["*:floor"] })).toMatchObject({
      kind: "ops",
      ops: [],
      said: "Ya está así: Porcelanato gris 20 × 20 en el piso.",
    });
  });
});

describe("free sizes, joints and colours", () => {
  it.each<[string, Finish]>([
    [
      "piso de porcelanato beige de 60x120 con junta negra de 2 mm",
      {
        material: "porcelanato",
        color: hex("beige"),
        tile: { w: 600, h: 1200 },
        joint: { mm: 2, color: hex("negro") },
      },
    ],
    [
      "el piso de cerámica terracota 30 por 30 trabada",
      { material: "ceramica", color: hex("terracota"), tile: { w: 300, h: 300 }, laying: "brick" },
    ],
    ["epóxico verde oscuro en todo el piso", { material: "epoxico", color: hex("verde oscuro") }],
  ])("%s", (phrase, finish) => {
    expect(say(phrase)).toMatchObject({ kind: "ops", ops: [set("*:floor", finish)] });
  });

  it("a phrase about two surfaces puts each its own", () => {
    const answer = say("piso de porcelanato gris 20x20 y muros de cerámica blanca 30x60");
    expect(answer).toMatchObject({
      kind: "ops",
      ops: [
        set("*:floor", { material: "porcelanato", color: hex("gris"), tile: TILE }),
        set("*:walls", {
          material: "ceramica",
          color: hex("blanco"),
          tile: { w: 300, h: 600 },
        }),
      ],
    });
  });

  it("darker or lighter starts from what is there", () => {
    const doc = plan({
      finishes: { "*:floor": { material: "porcelanato", color: hex("gris"), tile: TILE } },
    });
    const answer = say("más oscuro", { plan: doc, last: ["*:floor"] });
    const [op] = (answer as unknown as { ops: { finish: Finish }[] }).ops;
    expect(op?.finish).toMatchObject({ material: "porcelanato", tile: TILE });
    expect((op?.finish.color ?? "") < hex("gris")).toBe(true);
  });

  it("a colour alone for the floor asks what it is made of", () => {
    const answer = say("el piso gris claro");
    expect(answer).toMatchObject({ kind: "question" });
    expect((answer as unknown as { options: unknown[] }).options.length).toBeGreaterThan(1);
  });
});

describe("pieces and their parts", () => {
  it("«la cubierta del mesón de cobre»", () => {
    expect(say("La cubierta del mesón de cobre")).toEqual({
      kind: "ops",
      ops: [set("e1/top", { material: "cobre" })],
      said: "Cobre en la cubierta de «Mesón de trabajo».",
    });
  });

  it("a whole sink of copper, by its name", () => {
    expect(say("quiero el lavamanos de cobre")).toMatchObject({
      kind: "ops",
      ops: [set("e3", { material: "cobre" })],
    });
  });

  it("the legs of what is touched", () => {
    expect(say("las patas de acero negro", { picked: touching("e1", "equipment") })).toMatchObject({
      kind: "ops",
      ops: [set("e1/leg", { material: "acero-negro" })],
    });
  });

  it("a part that the piece does not have is asked, not invented", () => {
    const answer = say("la taza del mesón de cobre");
    expect(answer).toMatchObject({
      kind: "question",
      options: [{ label: "A la pieza entera", ops: [set("e1", { material: "cobre" })] }],
    });
  });

  it("each part with its own goes to who can read it whole", () => {
    expect(say("el mesón con cubierta de cobre y patas de acero negro")?.kind).toBe("partial");
  });
});

describe("what is not understood is never dropped in silence", () => {
  it.each([
    ["porcelanato gris 20x20 con una guarda azul en el piso"],
    ["piso de porcelanato gris 20x20 alrededor del refrigerador"],
    ["pintura gris con palmetas de 20x20 en los muros"],
    ["piso de porcelanato blanco y negro 20x20"],
    ["pintura gris grafito al lado de la campana"],
    ["cerámica blanca 20x20 en tres paredes"],
  ])("%s", (phrase) => {
    expect(say(phrase)?.kind).toBe("partial");
  });

  it.each([
    ["mueva el mesón 20 a la derecha"],
    ["agregue un mesón de acero de 150x70"],
    ["el mesón es de 150 x 70"],
    ["borre el lavamanos"],
    ["hola"],
  ])("%s is not about finishes", (phrase) => {
    expect(say(phrase)).toBeUndefined();
  });
});

describe("what is kept in the plan", () => {
  it("taking a finish off also takes the one of the space with its old name", () => {
    const old = "room:w1-w2-w3-w4:floor";
    const doc = room({ finishes: { [old]: { material: "porcelanato" } } });
    const answer = say("sáquele el porcelanato al piso", {
      plan: doc,
      picked: touching("r1", "floor"),
    });
    expect(answer).toMatchObject({ kind: "ops", ops: [{ op: "finish.clear", target: old }] });
  });

  it("choosing for every room replaces the one that had its own", () => {
    const doc = plan({ finishes: { "sp1:floor": { material: "gres" } } });
    const answer = say("piso de porcelanato", { plan: doc });
    expect((answer as unknown as { ops: unknown[] }).ops).toContainEqual({
      op: "finish.clear",
      target: "sp1:floor",
    });
  });
});
