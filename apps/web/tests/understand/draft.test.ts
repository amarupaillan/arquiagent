import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import rawL from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import rawSimple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import { draftOf } from "../../lib/understand/draft.ts";
import { piecesOf } from "../../lib/understand/pieces.ts";
import { PLAN_VIEW, SCENE_VIEW } from "./fixture.ts";

const load = (raw: unknown): PlanDoc => {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const L = load(rawL);
const SIMPLE = load(rawSimple);

function draft(doc: PlanDoc, said: string, ids: string[] = [], view = PLAN_VIEW) {
  const selected = piecesOf(doc).filter((piece) => ids.includes(piece.id));
  return draftOf({ doc, view, said, selected, lessons: [] });
}
const move = (id: string, direction: string, mm: number) => ({
  verb: "move_by",
  id,
  direction,
  mm,
});
const size = (id: string, dimension: string, mm: number, more = {}) => ({
  verb: "resize",
  id,
  dimension,
  mm,
  ...more,
});
const wall = (id: string, wall_id: string, more = {}) => ({
  verb: "snap_to",
  id,
  target: { kind: "wall", wall_id },
  ...more,
});

describe("una frase completa es una orden", () => {
  it.each<[string, string[], object[]]>([
    ["acerca el refrigerador a la pared de la derecha", [], [wall("e1", "w2")]],
    ["pega el refri a la muralla de la izquierda", [], [wall("e1", "w7")]],
    ["deja el refri a 20 de la pared de la derecha", [], [wall("e1", "w2", { gap: 200 })]],
    ["corre la puerta para abajo unos 20", [], [move("p1", "down", 200)]],
    ["oye, el refri muévelo como medio metro a la derecha", [], [move("e1", "right", 500)]],
    ["achica la ventana a un metro y medio", [], [size("v1", "width", 1500)]],
    ["la ventana más angosta, déjala en un metro veinte", [], [size("v1", "width", 1200)]],
    ["achica la ventana 30", [], [size("v1", "width", 1500)]],
    [
      "agranda la ventanita unos 20 para el lado derecho",
      [],
      [size("v1", "width", 2000, { keep: "left" })],
    ],
    ["la puerta hazla de 80", [], [size("p1", "width", 800)]],
    ["sube el antepecho de la ventana a uno veinte", [], [size("v1", "sill", 1200)]],
    ["baja la cenefa a 40", [], [size("s1", "drop", 400)]],
    ["el pilarcito ese sácalo", [], [{ verb: "delete", id: "k1" }]],
    ["borra la muralla que está marcada para botar", [], [{ verb: "delete", id: "w8" }]],
    ["gira el refri media vuelta", [], [{ verb: "rotate", id: "e1", by_deg: 180 }]],
    [
      "deja la puerta a medio metro del muro de abajo", // la puerta está en el muro del lado
      [],
      [wall("p1", "w5", { gap: 500 })],
    ],
    ["baja la cenefa 10", [], [size("s1", "drop", 400)]],
    ["deja el refri de dos metros", [], [size("e1", "width", 2000)]],
    [
      "el cielo de la bodega súbelo a dos setenta",
      [],
      [{ verb: "set_ceiling", space_id: "r2", h: 2700 }],
    ],
    ["la ventana 20 más ancha", [], [size("v1", "width", 2000)]],
    ["gíralo 45 a la izquierda", ["e1"], [{ verb: "rotate", id: "e1", by_deg: -45 }]],
    [
      "deja el cielo de la bodega a dos setenta",
      [],
      [{ verb: "set_ceiling", space_id: "r2", h: 2700 }],
    ],
    [
      "corre el refri 20 a la derecha y achica la ventana 30",
      [],
      [move("e1", "right", 200), size("v1", "width", 1500)],
    ],
  ])("«%s»", (said, selected, commands) => {
    expect(draft(L, said, selected)).toEqual({ kind: "clear", commands });
  });

  it("con un solo recinto, el techo es el de ese", () => {
    expect(draft(SIMPLE, "deja el techo a dos sesenta")).toEqual({
      kind: "clear",
      commands: [{ verb: "set_ceiling", space_id: "r1", h: 2600 }],
    });
  });
});

describe("en la maqueta", () => {
  it.each<[string, string, string]>([
    ["corre el muro del fondo 30 hacia el fondo", "w1", "up"],
    ["mueve el muro del fondo 30 cm hacia atrás", "w1", "up"],
    ["corre el muro del fondo 30 hacia adelante", "w1", "down"],
    ["mueve el muro de la derecha 30 cm a la izquierda", "w2", "left"],
  ])("«%s» mueve el muro", (said, id, direction) => {
    expect(draft(SIMPLE, said, [], SCENE_VIEW)).toEqual({
      kind: "clear",
      commands: [move(id, direction, 300)],
    });
  });

  it("subir un muro no es correrlo", () => {
    expect(draft(SIMPLE, "sube el muro del fondo 20", [], SCENE_VIEW)?.kind).not.toBe("clear");
  });
});

describe("si falta un dato, la pregunta trae qué tocar", () => {
  it.each<[string, string[], object[]]>([
    [
      "muévelo un poquito a la derecha",
      ["e1"],
      [move("e1", "right", 100), move("e1", "right", 200), move("e1", "right", 500)],
    ],
    [
      "corre el refri 30",
      [],
      [
        move("e1", "left", 300),
        move("e1", "right", 300),
        move("e1", "up", 300),
        move("e1", "down", 300),
      ],
    ],
    [
      "pega el refri a la pared",
      [],
      [wall("e1", "w7"), wall("e1", "w2"), wall("e1", "w1"), wall("e1", "w3")],
    ],
    ["gira el refri", [], [90, -90, 180].map((by_deg) => ({ verb: "rotate", id: "e1", by_deg }))],
    ["achica la ventana", [], [1700, 1600, 1300].map((mm) => size("v1", "width", mm))],
    ["agranda el refri 20", [], [size("e1", "width", 1600), size("e1", "depth", 1000)]],
    ["baja la cenefa 40", [], [size("s1", "drop", 400), size("s1", "drop", 700)]],
    ["corre el refri 5 a la derecha", [], [move("e1", "right", 50), move("e1", "right", 5000)]],
    [
      "deja el cielo a dos setenta",
      [],
      [{ space_id: "r1" }, { space_id: "r2" }, {}].map((where) => ({
        verb: "set_ceiling",
        ...where,
        h: 2700,
      })),
    ],
  ])("«%s»", (said, selected, commands) => {
    expect(draft(L, said, selected)).toMatchObject({ kind: "ask", sure: true, commands });
  });

  it("la pregunta se lee bien con el artículo", () => {
    expect(draft(L, "agranda el refri 20")).toMatchObject({
      text: "¿Qué medida del refrigerador 2 puertas cambio?",
    });
  });

  it("dos iguales: una opción por cada una", () => {
    const doc = structuredClone(L);
    doc.openings.p3 = { ...doc.openings.p1!, id: "p3", wall_id: "w5", offset: 1500 };
    const deletion = (id: string) => ({ verb: "delete", id });
    expect(draft(doc, "borra la puerta")).toMatchObject({
      kind: "ask",
      commands: [deletion("p1"), deletion("p3")],
    });
    expect(draft(doc, "borra la puerta", ["p3"])).toEqual({
      kind: "clear",
      commands: [deletion("p3")],
    });
  });

  it("con palabras que no conoce ofrece opciones, pero no se declara seguro", () => {
    expect(draft(L, "corre el refri una pizca a la derecha")).toMatchObject({
      kind: "ask",
      sure: false,
    });
  });
});

describe("lo que no entiende entero no lo da por claro", () => {
  it.each<[string, string[]]>([
    ["no corras el refri 20 a la derecha", []],
    ["lleva el refri al otro lado del muro de arriba", []],
    ["gira el refri 90 al otro lado", []],
    ["agranda la ventana 20 por lado", []],
    ["agranda la ventana 20 al otro lado", []],
    ["borra el muro de la izquierda, el de arriba", []],
    ["borra el muro de la izquierda y el de arriba", []],
    ["saca la puerta y llévala al muro de arriba", []],
    ["quita la campana y muévela 20 a la derecha", []],
    ["corre el refri 20 a la derecha hasta la pared", []],
    ["corre el refri 20 a la derecha si cabe", []],
    ["corre el refri un poco menos de 50 a la derecha", []],
    ["corre el refri 20 o 30 a la derecha", []],
    ["corre el refri 20 a la derecha del pilar", []],
    ["corre el refri hacia el pilar 20", []],
    ["corre una puerta 20 para abajo", []],
    ["corre otra puerta 20 para abajo", []],
    ["corre la mesa redonda 20 a la derecha", ["e1"]],
    ["pon una ventana de 80", []],
    ["pon la ventana de 80", []],
    ["baja la ventana 20", []],
    ["achica la ventana 30 a la derecha", []],
    ["deja la muralla de abajo marcada para botar", []],
    ["agrega un lavafondos de 60 por 60 al lado del pilar", []],
    ["cuánto mide la puerta", ["p1"]],
    // Se entienden, pero nada prueba que sean órdenes: también se dicen al contar o al pensar.
    ["que la cenefa baje unos 40", []],
    ["que el refri tenga dos metros", []],
    ["el techo a dos sesenta", []],
    ["el cielo de la bodega a dos setenta", []],
    ["córrelo", []],
    ["corre el refri a la pared del fondo, no, perdón, a la de la derecha", []],
    ["corre el refri para acá 20", []],
    ["córrelas 20 a la derecha", ["e1"]],
    ["pega el refri a la derecha", []],
    ["deja el refri a la derecha", []],
    ["corre el refri 20 grados a la derecha", []],
  ])("«%s»", (said, selected) => {
    expect(draft(L, said, selected)?.kind).not.toBe("clear");
  });

  it("no ofrece correr lo que se pide arrimar o girar", () => {
    for (const said of ["pega el refri a la derecha", "corre el refri 20 grados a la derecha"]) {
      expect(draft(L, said)).toBeNull();
    }
  });

  it("una campana que «baja» puede ser de altura", () => {
    expect(draft(SIMPLE, "baja la campana 20")?.kind).not.toBe("clear");
    expect(draft(SIMPLE, "corre la campana 20 para abajo")?.kind).toBe("clear");
    expect(draft(L, "sube el refri 20", [], SCENE_VIEW)?.kind).not.toBe("clear");
  });

  it("contestando una pregunta o con un lugar marcado, decide la IA", () => {
    const input = { doc: L, view: PLAN_VIEW, selected: [], lessons: [] };
    const said = "corre el refri 20 a la derecha";
    expect(draftOf({ ...input, said, asked: "¿Cuál?" })).toBeNull();
    expect(draftOf({ ...input, said, hitId: "e1" })).toBeNull();
  });
});

describe("con varias elegidas", () => {
  const both = ["e1", "e2"];
  it("lo mismo a cada una, primero la que va adelante", () => {
    expect(draft(SIMPLE, "bórralas", both)).toEqual({
      kind: "clear",
      commands: [
        { verb: "delete", id: "e1" },
        { verb: "delete", id: "e2" },
      ],
    });
    expect(draft(SIMPLE, "córrelas 20 a la izquierda", both)).toEqual({
      kind: "clear",
      commands: [move("e1", "left", 200), move("e2", "left", 200)],
    });
    expect(draft(SIMPLE, "córrelas 20 a la derecha", both)).toEqual({
      kind: "clear",
      commands: [move("e2", "right", 200), move("e1", "right", 200)],
    });
  });

  it("si nombra otra cosa, no es para las elegidas", () => {
    const read = draft(SIMPLE, "borra la campana", both);
    expect(read).toEqual({ kind: "clear", commands: [{ verb: "delete", id: "e3" }] });
  });

  it("lo que no quiere hacer no se hace", () => {
    expect(draft(SIMPLE, "no las borres", both)).toBeNull();
    expect(draft(SIMPLE, "no quiero borrarlas", both)).toBeNull();
  });
});
