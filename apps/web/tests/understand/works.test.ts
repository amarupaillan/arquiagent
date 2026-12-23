import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import { labelOf } from "../../lib/understand/labels.ts";
import { readLevels } from "../../lib/understand/levels.ts";
import { piecesOf } from "../../lib/understand/pieces.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import { understand } from "../../lib/understand/route.ts";
import { readServices } from "../../lib/understand/services.ts";
import { PLAN_VIEW } from "./fixture.ts";

/** Cocina simple con dos freidoras, un punto de gas en el muro `w1` y una canaleta. */
function kitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  const doc = read.plan;
  const fryer = (id: string, x: number) => ({
    id,
    label: "Freidora",
    footprint: { w: 400, d: 700 },
    position: { x, y: 3650 },
    rotation: 180,
    provisional: true,
  });
  doc.equipment.f1 = fryer("f1", 2300);
  doc.equipment.f2 = fryer("f2", 3500);
  doc.services = {
    g1: {
      id: "g1",
      service: "gas",
      host: { on: "wall", wall_id: "w1", offset: 1000, side: "left" },
      equipment_ids: ["e2"],
    },
    d1: {
      id: "d1",
      service: "drain",
      host: { on: "floor", at: { x: 2000, y: 2000 } },
      run: { to: { x: 3000, y: 2000 }, width: 200 },
      equipment_ids: [],
    },
  };
  doc.floor_levels = {
    z1: {
      id: "z1",
      polygon: [
        { x: 0, y: 1200 },
        { x: 900, y: 1200 },
        { x: 900, y: 2600 },
        { x: 0, y: 2600 },
      ],
      shape: { kind: "flat", z: 150 },
    },
  };
  return doc;
}
const doc = kitchen();
const pick = (ids: string[]) => piecesOf(doc).filter((piece) => ids.includes(piece.id));
const HERE = { entity_id: "r1", point: { x: 1000, y: 3000, z: 0 } };
const context = (ids: string[], hit?: typeof HERE) => ({
  doc,
  view: PLAN_VIEW,
  selected: pick(ids),
  hit,
});
const works = (said: string, ids: string[] = [], hit?: typeof HERE) =>
  readServices({ said, ...context(ids, hit) });
const floor = (said: string, ids: string[] = [], hit?: typeof HERE) =>
  readLevels({ said, ...context(ids, hit) });
const add = (service: string, more = {}) => ({ verb: "add_service", service, ...more });
const need = (id: string, service: string, needed: boolean, more = {}) => ({
  verb: "set_need",
  id,
  service,
  needed,
  ...more,
});

describe("poner puntos", () => {
  it.each<[string, string[], object[]]>([
    ["ponle gas", ["f1"], [add("gas", { equipment_id: "f1" })]],
    ["ponle gas a la freidora de la izquierda", [], [add("gas", { equipment_id: "f1" })]],
    ["agrega un punto de gas para la cocina 4 platos", [], [add("gas", { equipment_id: "e2" })]],
    ["pon un enchufe a 40 cm del piso", ["f1"], [add("power", { equipment_id: "f1", z: 400 })]],
    ["agrega un desagüe al lavaplatos", [], [add("drain", { equipment_id: "e1" })]],
    [
      "ponle agua fría y caliente al lavaplatos",
      [],
      [add("water_cold", { equipment_id: "e1" }), add("water_hot", { equipment_id: "e1" })],
    ],
    ["ponle extracción a la campana", [], [add("exhaust", { equipment_id: "e3" })]],
    [
      "pon una canaleta de 1,20 de largo y 30 cm de ancho",
      ["e1"],
      [add("drain", { equipment_id: "e1", channel: { length: 1200, width: 300 } })],
    ],
    ["agrega un punto de luz", [], [add("power")]],
  ])("%s", (said, ids, commands) => {
    expect(works(said, ids)).toEqual({ kind: "clear", commands });
  });

  it("acá es donde tocó", () => {
    const at = { x: 1000, y: 3000 };
    expect(works("pon un enchufe acá", [], HERE)).toEqual({
      kind: "clear",
      commands: [add("power", { at })],
    });
    expect(works("pon un enchufe acá")).toBeNull();
  });

  it("agua, a secas, pregunta cuál; dos freidoras, también", () => {
    expect(works("ponle agua al lavaplatos")).toMatchObject({
      kind: "ask",
      text: "¿Agua fría o caliente?",
    });
    expect(works("ponle gas a la freidora")).toEqual({
      kind: "ask",
      text: "¿Para cuál de ellos?",
      commands: [add("gas", { equipment_id: "f1" }), add("gas", { equipment_id: "f2" })],
    });
  });
});

describe("lo que necesita un equipo", () => {
  it.each<[string, string[], object[]]>([
    ["la cocina 4 platos necesita gas", [], [need("e2", "gas", true)]],
    ["esta es eléctrica", ["f1"], [need("f1", "power", true)]],
    [
      "el lavaplatos no necesita agua",
      [],
      [need("e1", "water_cold", false), need("e1", "water_hot", false)],
    ],
    [
      "La cocina 4 platos necesita gas de 3/4 pulg. según la Ficha Fagor",
      [],
      [need("e2", "gas", true, { value: "3/4 pulg.", source: "la Ficha Fagor" })],
    ],
  ])("%s", (said, ids, commands) => {
    expect(works(said, ids)).toEqual({ kind: "clear", commands });
  });
});

describe("conectar", () => {
  const link = (id: string, equipment_id: string, on: boolean) => ({
    verb: "link_service",
    id,
    equipment_id,
    on,
  });
  it.each<[string, string[], object[]]>([
    ["conecta el punto de gas a la freidora de la derecha", [], [link("g1", "f2", true)]],
    ["conecta el lavaplatos a la canaleta", [], [link("d1", "e1", true)]],
    ["conéctalo a la freidora de la izquierda", ["g1"], [link("g1", "f1", true)]],
    ["desconecta el gas de la cocina 4 platos", [], [link("g1", "e2", false)]],
    ["conecta la luz al lavaplatos", [], [add("power", { equipment_id: "e1" })]],
  ])("%s", (said, ids, commands) => {
    expect(works(said, ids)).toEqual({ kind: "clear", commands });
  });
});

describe("el piso a distintas alturas", () => {
  const at = { x: 1000, y: 3000 };
  const set = (place: object, to: object) => ({ verb: "set_floor", at: place, to });
  it.each<[string, string[], object]>([
    [
      "ese sector está 15 cm más arriba",
      ["z1"],
      set({ kind: "level", id: "z1" }, { kind: "flat", mm: 150 }),
    ],
    [
      "el lado derecho del piso está 15 cm más arriba",
      [],
      set({ kind: "room", at, side: "right" }, { kind: "flat", mm: 150 }),
    ],
    [
      "baja 10 cm el piso de la cocina",
      [],
      set({ kind: "room", at: { x: 2500, y: 2200 } }, { kind: "shift", mm: -100 }),
    ],
    [
      "pon una rampa de 1,50 de largo a la izquierda que suba 20 cm",
      [],
      set({ kind: "room", at, side: "left", depth: 1500 }, { kind: "ramp", mm: 200 }),
    ],
    [
      "dale al piso una pendiente de 2% hacia la canaleta",
      [],
      set({ kind: "room", at }, { kind: "fall", percent: 2 }),
    ],
    [
      "el piso cae 1,5 por ciento hacia la canaleta",
      [],
      set({ kind: "room", at }, { kind: "fall", percent: 1.5 }),
    ],
    ["deja el piso parejo", ["z1"], set({ kind: "level", id: "z1" }, { kind: "flat", mm: 0 })],
  ])("%s", (said, ids, command) => {
    expect(floor(said, ids, HERE)).toEqual({ kind: "clear", commands: [command] });
  });

  it.each<[string, object]>([
    ["sube 5 cm ese sector", { kind: "shift", mm: 50 }],
    ["súbelo 5 cm", { kind: "shift", mm: 50 }],
    ["ese sector está 5 cm más arriba", { kind: "flat", mm: 50 }],
  ])("%s: desde donde está o desde el resto", (said, to) => {
    const found = floor(said, ["z1"], HERE);
    if (found) expect(found.commands).toEqual([set({ kind: "level", id: "z1" }, to)]);
    else expect(said).toBe("súbelo 5 cm");
  });

  it.each([
    ["súbela 15 cm del piso", "e3"],
    ["súbela a 1,50 del piso", "e3"],
    ["bájala a 1 metro del piso", "f1"],
    ["súbelo a 1,20 del piso", "g1"],
    ["baja esa parte 20 cm", "e3"],
  ])("«%s» con una pieza elegida no es del piso", (said, id) => {
    expect(floor(said, [id], HERE)).toBeNull();
  });

  it("ese sector, sin nada marcado, pregunta qué parte", () => {
    const found = floor("ese sector está 15 cm más arriba", [], HERE);
    expect(found).toMatchObject({ kind: "ask", text: "¿Qué parte del piso?" });
    expect(found?.commands.map((command) => labelOf(command, doc, PLAN_VIEW))).toEqual([
      "Subir 15 cm todo el piso",
      "Subir 15 cm la mitad de la izquierda",
      "Subir 15 cm la mitad de abajo",
    ]);
  });

  it("el largo de una rampa o de unas gradas no se inventa", () => {
    expect(floor("pon una rampa a la derecha que suba 20 cm")).toMatchObject({
      kind: "ask",
      text: "¿Cuánto avanza?",
    });
    const steps = floor("pon 2 gradas a la derecha de 17 cm cada una");
    expect(steps?.commands[0]).toMatchObject({
      at: { side: "right", depth: 560 },
      to: { kind: "steps", mm: 340, count: 2 },
    });
  });
});

describe("más de una cosa en la frase", () => {
  const read = (said: string) => readServices({ said, ...context([]) });
  it("a uno y a otro: un punto para cada uno", () => {
    expect(read("ponle luz a la campana y al lavaplatos")?.commands).toEqual([
      add("power", { equipment_id: "e3" }),
      add("power", { equipment_id: "e1" }),
    ]);
  });
  it.each([
    "ponle luz a la campana y a la cosa rara",
    "conecta el gas a la campana y al lavaplatos",
    "la cocina 4 platos necesita gas de 3/4 y electricidad de 220",
    "la cocina 4 platos necesita gas de 3/4 pero todavía no hay",
    "el lavaplatos necesita agua fría de la red y desagüe según ficha",
  ])("%s: no contesta por la mitad", (said) => {
    expect(read(said)).toBeNull();
  });
  it("una medida con «y media» sigue siendo una sola", () => {
    expect(read("la cocina 4 platos necesita gas de 1 pulgada y media")?.commands).toMatchObject([
      { service: "gas", value: "1 pulgada y media" },
    ]);
  });
});

describe("lo que no es de esto", () => {
  it.each([
    "corre la freidora 20 a la derecha",
    "sube la campana 15 cm",
    "ponle una campana a la cocina a gas",
    "cambia la cocina por una a gas",
    "la freidora está 20 cm más arriba",
    "no le pongas gas a la freidora",
    "el maestro dijo que necesita gas",
    "¿la freidora necesita gas?",
    "pon piso de porcelanato",
    "el cielo con pendiente de 5%",
    "sube el cielo del sector 20 cm",
    "agrega un ducto de extracción de 40 al medio",
    "borra el punto de gas",
    "sube el nivel del mesón 10 cm",
    "agrega una ventana al lado derecho",
  ])("%s", (said) => {
    expect(works(said, ["f1"], HERE)).toBeNull();
    expect(floor(said, ["f1"], HERE)).toBeNull();
  });
});

describe("desde la frase hasta el plano", () => {
  const ask = (said: string, ids: string[] = [], hit?: typeof HERE) =>
    understand(
      { said, ...context(ids, hit), awaiting: null },
      {
        resolve: planResolver,
        apply: planApplier,
        ai: null,
        taught: () => Promise.resolve(null),
        background: () => Promise.resolve({ similar: [], lessons: [], knowledge: [] }),
      },
    );
  it.each<[string, string[], string]>([
    ["ponle gas", ["f1"], "service.add"],
    ["borra el punto de gas", [], "service.delete"],
    ["corre el punto de gas 20 cm a la derecha", [], "service.set"],
    ["borra la canaleta", [], "service.delete"],
    ["borra el desnivel", [], "floor_level.delete"],
  ])("%s", async (said, ids, op) => {
    const answer = await ask(said, ids);
    expect(answer).toMatchObject({ level: "quick", kind: "ops" });
    expect(answer.kind === "ops" ? answer.ops.map((item) => item.op) : []).toContain(op);
  });

  it("un equipo que queda entre dos pisos se pregunta", async () => {
    expect(await ask("el lado derecho del piso está 5 cm más abajo")).toMatchObject({
      kind: "question",
      text: "El lavaplatos queda parte arriba y parte abajo. ¿Cómo va?",
      options: [
        { label: "Todo en la parte alta" },
        { label: "Todo en la parte baja" },
        { label: "Así, con patas niveladoras" },
      ],
    });
  });

  it("con una propuesta a la vista se entiende igual", async () => {
    const answer = await understand(
      { said: "ponle gas", ...context(["f1"]), awaiting: "proposal" },
      {
        resolve: planResolver,
        apply: planApplier,
        ai: null,
        taught: () => Promise.resolve(null),
        background: () => Promise.resolve({ similar: [], lessons: [], knowledge: [] }),
      },
    );
    expect(answer).toMatchObject({ kind: "ops", commands: [{ verb: "add_service" }] });
  });

  it("dice qué falta en vez de adivinar", async () => {
    expect(await ask("agrega un punto de luz")).toMatchObject({
      kind: "cannot",
      message: "Toque el lugar donde va el punto de electricidad, o el equipo que lo necesita.",
    });
  });
});
