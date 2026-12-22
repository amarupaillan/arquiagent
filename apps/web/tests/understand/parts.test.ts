import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import { type Command, type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import { judge } from "../../lib/understand/check.ts";
import { labelOf } from "../../lib/understand/labels.ts";
import { readParts } from "../../lib/understand/parts.ts";
import { piecesOf } from "../../lib/understand/pieces.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import { understand } from "../../lib/understand/route.ts";
import { PLAN_VIEW } from "./fixture.ts";

/** La cocina de siempre con dos mesones abajo: `m1` a la izquierda y `m2` a la derecha. */
function kitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  const doc = read.plan;
  const table = (id: string, x: number) => ({
    id,
    label: "Mesón",
    footprint: { w: 1200, d: 700 },
    position: { x, y: 3650 },
    rotation: 180,
    provisional: true,
  });
  doc.equipment.m1 = table("m1", 700);
  doc.equipment.m2 = table("m2", 3000);
  return doc;
}
const doc = kitchen();
const pick = (ids: string[]) => piecesOf(doc).filter((piece) => ids.includes(piece.id));
const read = (said: string, ids: string[] = ["m1"]) =>
  readParts({ said, doc, view: PLAN_VIEW, selected: pick(ids) });
const part = (part: string, on: boolean, id = "m1", more = {}) => ({
  verb: "set_part",
  id,
  part,
  on,
  ...more,
});
const wall = { hold: { kind: "wall" } };
const base = { hold: { kind: "base" } };

describe("sacar y poner partes a lo que tiene elegido", () => {
  it.each<[string, object[]]>([
    ["sácale las patas", [part("legs", false)]],
    ["Cámbialo de esta manera, sácale las patas.", [part("legs", false)]],
    ["sacale las patitas por favor", [part("legs", false)]],
    ["quítale las patas a este mesón", [part("legs", false)]],
    ["saca las patas", [part("legs", false)]],
    ["quiero que le saques las patas", [part("legs", false)]],
    ["déjalo sin patas", [part("legs", false)]],
    ["hazlo sin patas, en voladizo", [part("legs", false, "m1", wall)]],
    ["déjalo en voladizo", [part("legs", false, "m1", wall)]],
    ["sácale las patas y déjalo colgado al muro", [part("legs", false, "m1", wall)]],
    ["ciérralo hasta el piso", [part("legs", false, "m1", base)]],
    ["sácale las patas y que quede cerrado hasta el piso", [part("legs", false, "m1", base)]],
    ["ponle patas", [part("legs", true)]],
    ["sácale la repisa de abajo", [part("shelf", false)]],
    ["déjalo sin repisa", [part("shelf", false)]],
    ["agrégale una repisa abajo", [part("shelf", true)]],
    ["ponle respaldo", [part("splashback", true)]],
    ["ponle un salpicadero", [part("splashback", true)]],
    ["quítale el respaldo", [part("splashback", false)]],
    ["sácale las patas y la repisa", [part("legs", false), part("shelf", false)]],
    ["sácale las patas y ponle respaldo", [part("legs", false), part("splashback", true)]],
  ])("%s", (said, commands) => {
    expect(read(said)).toEqual({ kind: "clear", commands });
  });
});

describe("de qué pieza habla", () => {
  it("la que nombra manda sobre la elegida", () => {
    expect(read("sácale las patas al mesón de la derecha")).toEqual({
      kind: "clear",
      commands: [part("legs", false, "m2")],
    });
    expect(read("quita las patas del lavaplatos")).toEqual({
      kind: "clear",
      commands: [part("legs", false, "e1")],
    });
  });

  it("con dos iguales y ninguna elegida, pregunta cuál", () => {
    expect(read("sácale las patas al mesón", [])).toEqual({
      kind: "ask",
      text: "¿Cuál de ellas?",
      commands: [part("legs", false, "m1"), part("legs", false, "m2")],
    });
  });

  it("sin nada elegido ni nombrado, no adivina", () => {
    expect(read("sácale las patas", [])).toBeNull();
  });

  it("lo que nombra y no está en el plano no es lo elegido", () => {
    expect(read("sácale las patas a la silla")).toBeNull();
  });
});

describe("lo que no es una orden de estas", () => {
  it.each([
    "no le saques las patas",
    "le saqué las patas",
    "por qué no tiene patas",
    "el maestro dijo que le sacaran las patas",
    "ponle una repisa arriba",
    "pon una repisa en el muro",
    "sácale las patas y córrelo 20 a la derecha",
    "sácale una pata",
    "píntale las patas rojas",
    "sácale 20 a las patas",
    "córrelo 20 a la derecha",
    "bórralo",
  ])("%s", (said) => {
    expect(read(said)).toBeNull();
  });
});

describe("desde la frase hasta el plano", () => {
  const ask = (said: string, replies: ScriptedReply[] | null = null, ids = ["m1"]) =>
    understand(
      { said, selected: pick(ids), doc, view: PLAN_VIEW, awaiting: null },
      {
        resolve: planResolver,
        apply: planApplier,
        ai:
          replies === null
            ? null
            : { ai: createFakeAiProvider({ replies }), model: "claude-haiku-5-5" },
        taught: async () => null,
        background: async () => ({ similar: [], lessons: [], knowledge: [] }),
      },
    );

  it("«sácale las patas» sale sin IA", async () => {
    expect(await ask("sácale las patas")).toMatchObject({
      level: "quick",
      kind: "ops",
      spent: null,
      ops: [{ op: "equipment.set", id: "m1", patch: { build: { stand: "wall" } } }],
    });
  });

  it("varias cosas en una frase las lee el modelo chico, y se comprueba igual", async () => {
    const reply = {
      commands: [
        { verb: "set_part", id: "m1", part: "legs", on: false },
        { verb: "move_by", id: "m1", direction: "right", mm: 200 },
      ],
      question: null,
      beyond: null,
      confidence: 0.95,
    };
    const answer = await ask("sácale las patas y córrelo 20 a la derecha", [
      { output: reply },
    ] as unknown as ScriptedReply[]);
    expect(answer).toMatchObject({ level: "interpret", kind: "ops" });
  });
});

describe("lo que responde la IA", () => {
  const problems = (said: string, command: object, ids = ["m1"]) =>
    judge([command as Command], {
      said,
      doc,
      view: PLAN_VIEW,
      selected: pick(ids),
      lessons: [],
    }).problems;

  it("vale si es la parte y la pieza de que habló", () => {
    expect(problems("a ver, sácale esas patas que tiene", part("legs", false))).toEqual([]);
    expect(problems("sácale las patas al lavaplatos", part("legs", false, "e1"))).toEqual([]);
  });

  it("no vale otra parte, otra pieza, al revés, ni borrar la pieza entera", () => {
    expect(problems("sácale las patas", part("shelf", false))).not.toEqual([]);
    expect(problems("sácale las patas al lavaplatos", part("legs", false))).not.toEqual([]);
    expect(problems("sácale las patas", part("legs", true))).not.toEqual([]);
    expect(problems("saca las patas", { verb: "delete", id: "m1" })).not.toEqual([]);
    expect(problems("sácale las patas", part("legs", false, "w1"))).not.toEqual([]);
  });
});

describe("cómo se lee en un botón", () => {
  it.each<[object, string]>([
    [part("legs", false, "e1"), "Sacarle las patas al lavaplatos"],
    [part("legs", false, "e1", wall), "Dejar el lavaplatos sin patas, afirmado al muro"],
    [part("legs", false, "e1", base), "Dejar el lavaplatos sin patas, cerrado hasta el piso"],
    [part("splashback", true, "e1"), "Ponerle respaldo al lavaplatos"],
    [part("shelf", false, "e1"), "Sacarle la repisa al lavaplatos"],
  ])("%o", (command, label) => {
    expect(labelOf(command as Command, doc, PLAN_VIEW)).toBe(label);
  });
});
