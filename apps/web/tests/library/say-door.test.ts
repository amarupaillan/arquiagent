import type { Hit, PlanDoc } from "@arquiagent/plan-contract";
import { apply, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import type { Opening } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import type { Said } from "../../lib/library/add";
import { GENERIC } from "../../lib/library/kinds";
import { sayProduct } from "../../lib/library/say";
import { sayDoor } from "../../lib/library/say-door";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

/** Recinto de 5 × 4 m, con las puertas que se pidan. */
function room(doors: Array<[string, string, number]> = []): PlanDoc {
  const wall = (id: string, a: [number, number], b: [number, number]) =>
    ({
      op: "wall.add",
      id,
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      thickness: 100,
      kind: "existing",
    }) as const;
  const built = apply(emptyDoc(), [
    wall("n", [0, 0], [5000, 0]),
    wall("e", [5000, 0], [5000, 4000]),
    wall("s", [5000, 4000], [0, 4000]),
    wall("w", [0, 4000], [0, 0]),
    ...doors.map(
      ([id, wall_id, offset]) =>
        ({ op: "opening.add", id, wall_id, offset, width: 900, type: "door" }) as const,
    ),
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
const input = (said: string, more: { doc?: PlanDoc; hit?: Hit; selected?: string[] } = {}) => ({
  said,
  doc: more.doc ?? room(),
  view: PLAN_VIEW,
  hit: more.hit,
  selected: more.selected ?? [],
  products: GENERIC,
  newId: () => "e-1",
});
const say = (said: string, more: Parameters<typeof input>[1] = {}) => sayDoor(input(said, more));
function run(answer: Said | null, doc = room()): { door: Opening; doc: PlanDoc; said: string } {
  if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
  const ran = runCommands(doc, answer.commands, PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  return { door: ran.doc.openings["o-1"] ?? ran.doc.openings.p1!, doc: ran.doc, said: ran.said };
}

describe("pedir una puerta", () => {
  it.each([
    ["pon una puerta en el muro de la derecha", undefined],
    ["pon una puerta batiente en el muro de la derecha", undefined],
    ["agrega una puerta corredera en el muro de la derecha", "sliding"],
    ["ponme una puerta de vaivén contra el muro de la derecha", "swing"],
    ["pon una cortina de lamas en el muro de la derecha", "strip"],
    ["pon una puerta de cámara de frío en el muro de la derecha", "cold_room"],
    ["necesito una puerta frigorífica en el muro de la derecha", "cold_room"],
  ])("%s", (said, leaf) => {
    const { door } = run(say(said));
    expect(door).toMatchObject({ wall_id: "e", type: "door", width: 900 });
    expect(door.leaf).toBe(leaf);
  });

  it("usa el ancho que dijo; si no lo dijo, lo anota como supuesto", () => {
    const told = run(say("pon una puerta corredera de 1,20 en el muro de arriba"));
    expect(told.door).toMatchObject({ width: 1200, wall_id: "n" });
    expect(told.doc.facts["o-1.width"]).toEqual({ source: "voice", sure: "read" });
    expect(told.said).toBe("Agregué una puerta corredera de 1,20 m.");
    const guessed = run(say("pon una puerta en el muro de arriba"));
    expect(guessed.doc.facts["o-1.width"]).toEqual({ source: "default", sure: "assumed" });
    expect(guessed.said).toBe("Agregué una puerta batiente de 0,90 m de ancho supuesto.");
  });

  it("de dos hojas, y abriendo hacia adentro", () => {
    expect(
      run(say("pon una puerta de vaivén de dos hojas en el muro de abajo")).door,
    ).toMatchObject({ leaf: "swing", swing: "double" });
    // Cada muro corre en su sentido, y adentro queda siempre a su izquierda.
    for (const side of ["arriba", "abajo", "la izquierda", "la derecha"]) {
      expect(run(say(`pon una puerta en el muro de ${side}`)).door.swing).toBe("left");
    }
  });

  it("sin decir dónde, pregunta en qué muro", () => {
    const answer = say("pon una puerta corredera");
    expect(answer).toMatchObject({
      kind: "question",
      text: "¿En qué muro pongo la puerta corredera?",
    });
    expect(answer?.kind === "question" && answer.options).toHaveLength(4);
  });

  it("acá es donde tocó, y no queda encima de otra", () => {
    const hit: Hit = { entity_id: "n", point: { x: 1000, y: 0, z: 0 } };
    expect(run(say("pon una puerta acá", { hit })).door).toMatchObject({
      wall_id: "n",
      offset: 550,
    });
    const doc = room([["p1", "n", 700]]);
    const { door } = run(say("pon una puerta de lamas acá", { hit, doc }), doc);
    expect(door.offset).toBeGreaterThanOrEqual(1600);
  });

  it("si no cabe, lo dice y no pone nada", () => {
    expect(say("pon una puerta corredera de 5,50 en el muro de arriba")).toMatchObject({
      kind: "cannot",
    });
  });

  it.each([
    "pon un refrigerador de dos puertas en el muro de arriba",
    "puse una puerta corredera en el muro de arriba",
    "corre la puerta 20",
    "borra la puerta",
    "pon una puerta corredera y un mesón",
    "¿la puerta es corredera?",
  ])("no se mete con: %s", (said) => {
    expect(say(said, { doc: room([["p1", "n", 700]]) })).toBeNull();
  });
});

describe("cambiar la puerta que ya está", () => {
  const doc = room([["p1", "n", 700]]);
  it.each([
    ["que la puerta sea corredera", "sliding"],
    ["cambia la puerta por una cortina de lamas", "strip"],
    ["la puerta que sea de vaivén", "swing"],
    ["haz la puerta corredera", "sliding"],
  ])("%s", (said, leaf) => {
    const { door, said: told } = run(say(said, { doc }), doc);
    expect(door.leaf).toBe(leaf);
    expect(told).toMatch(/^Ahora es una /);
  });

  it("la elegida, aunque no la nombre", () => {
    const two = room([
      ["p1", "n", 700],
      ["p2", "s", 700],
    ]);
    const { doc: after } = run(say("cámbiala a corredera", { doc: two, selected: ["p2"] }), two);
    expect(after.openings.p2?.leaf).toBe("sliding");
    expect(after.openings.p1?.leaf).toBeUndefined();
  });

  it("con dos y sin elegir, pregunta cuál", () => {
    const two = room([
      ["p1", "n", 700],
      ["p2", "s", 700],
    ]);
    const answer = say("que la puerta sea corredera", { doc: two });
    expect(answer).toMatchObject({ kind: "question", text: "¿Cuál puerta?" });
    expect(say("cámbiala a corredera", { doc: two })).toBeNull();
  });

  it("volver a batiente no deja rastro, y si ya lo es, lo dice", () => {
    const { doc: sliding } = run(say("que la puerta sea corredera", { doc }), doc);
    const { doc: back } = run(say("que la puerta sea batiente", { doc: sliding }), sliding);
    expect(back.openings.p1).toEqual(doc.openings.p1);
    expect(say("que la puerta sea batiente", { doc })).toMatchObject({ kind: "cannot" });
  });
});

describe("pedir los equipos nuevos", () => {
  it.each([
    ["un abatidor", "Abatidor"],
    ["un abatidor de temperatura", "Abatidor"],
    ["un ablandador", "Ablandador de agua"],
    ["un descalcificador de agua", "Ablandador de agua"],
    ["un filtro de agua", "Filtro de agua"],
    ["un purificador de agua", "Filtro de agua"],
    ["una repisa", "Repisa de muro"],
    ["una repisa lisa", "Repisa de muro"],
    ["una repisa mural", "Repisa de muro"],
    ["una repisa de rejilla", "Repisa de rejilla"],
    ["una repisa de pie", "Estantería"],
    ["una estantería", "Estantería"],
    ["una estantería de rejilla", "Estantería de rejilla"],
    ["una repisa de pie de rejilla", "Estantería de rejilla"],
  ])("%s", (what, label) => {
    const answer = sayProduct(input(`pon ${what} en el muro de arriba`));
    if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
    const ran = runCommands(room(), answer.commands, PLAN_VIEW, resolveCommand);
    if (ran.kind !== "ops") throw new Error(ran.kind);
    expect(ran.doc.equipment["e-1"]?.label).toBe(label);
    expect(ran.doc.facts["e-1.footprint"]?.sure).toBe("assumed");
  });
});
