import type { Command, PlanDoc } from "@arquiagent/plan-contract";
import { readPlan } from "@arquiagent/plan-contract";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import dining from "@arquiagent/plan-contract/fixtures/comedor-boveda.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import { judge } from "../../lib/understand/check.ts";
import { draftOf } from "../../lib/understand/draft.ts";
import { nameTokens, type Piece, piecesOf } from "../../lib/understand/pieces.ts";
import { plain } from "../../lib/understand/quantities.ts";
import { quickCommand } from "../../lib/understand/quick.ts";
import type { Selected } from "../../lib/understand/types.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

const load = (raw: unknown): PlanDoc => {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const PLANS = [kitchen(), load(simple), load(dining)];

/** Lo que harían las reglas, sin IA. null: no hacen nada solas. */
function alone(doc: PlanDoc, said: string, selected: readonly Selected[]): Command[] | null {
  const quick = quickCommand(said, { doc, view: PLAN_VIEW, selected, awaiting: null });
  if (quick.kind === "command") return [quick.command];
  if (quick.kind !== "unsure") return null;
  const draft = draftOf({ doc, view: PLAN_VIEW, said, selected, lessons: [] });
  return draft?.kind === "clear" ? draft.commands : null;
}

const FEMININE = /^(?:puerta|ventana|campana|cenefa|cocina|nota|extracción|bodega)/;
const the = ({ name }: Piece): string => `${FEMININE.test(plain(name)) ? "la" : "el"} ${name}`;
const it_ = ({ name }: Piece): string => (FEMININE.test(plain(name)) ? "la" : "lo");

/** `N`: la pieza con artículo. `O`: su pronombre. */
const NOT_ORDERS = [
  // reclamos
  "por qué borraste N",
  "borraste N",
  "borré N",
  "se borró N",
  "me borraste N",
  "quién sacó N",
  "por qué se corrió N 20 a la derecha",
  "por qué corriste N 20 a la derecha",
  "corriste N 20 a la derecha",
  "corrí N 20 a la derecha",
  "giré N 90",
  "saqué N",
  "boté N",
  "dejé N de 80 de ancho",
  "te pasaste, N quedó 20 a la derecha",
  "otra vez me borras N",
  "ya me sacaste N",
  // preguntas
  "¿borro N?",
  "¿saca N?",
  "cuánto mide N",
  "cuánto es 20 a la derecha de N",
  "dónde está N",
  "se puede borrar N",
  "se puede correr N 20 a la derecha",
  "y si borra N",
  "qué pasa si corre N 20 a la derecha",
  "cómo se borra N",
  "conviene sacar N",
  "puedo sacar N",
  // descripciones
  "N está 20 a la derecha",
  "N esta 20 a la derecha",
  "N estaba 20 más a la derecha",
  "N quedó 20 a la izquierda",
  "N tiene 80 de ancho",
  "N mide 80 de ancho",
  "N corre 20 a la derecha",
  "N gira 90 a la izquierda",
  "N va 20 a la derecha",
  "N baja a 2,20",
  "N de 80 a la izquierda",
  "N a la derecha 20",
  "N 20 a la derecha",
  "N de 80",
  "ahí está N de 80 de ancho",
  "N era de 80 de ancho",
  // pensando en voz alta
  "a ver, N 20 a la derecha",
  "yo creo que N 20 a la derecha",
  "quizás borrar N",
  "habría que borrar N",
  "podría sacar N",
  "me gustaría correr N 20 a la derecha",
  "estoy pensando en sacar N",
  "borrar N",
  // negaciones
  "no borres N",
  "no saques N",
  "no me borre N",
  "tampoco borra N",
  "nunca borra N",
  "no quiero correr N 20 a la derecha",
  "sin correr N 20 a la derecha",
  "mejor no borra N",
  "antes de borrar N",
  // a otra persona, o lo que dijo otro
  "Pedro borra N",
  "dile que borre N",
  "él saca N",
  "el maestro corre N 20 a la derecha",
  "el cliente dice que borra N",
  "me dijeron que saque N",
  "me dijo corre N 20 a la derecha",
  "el dueño quiere correr N 20 a la derecha",
  // a medias, o con algo más
  "borra N de",
  "borra N un poco",
  "saca N un poco",
  "saca N de ahí y",
  "borra N o",
  "borra N si estorba",
  "borra N cuando termines",
  "corre N 20 a la derecha si cabe",
  "borra casi N",
  "borra al lado de N",
  "borra N que está mal",
  "borra lo de N",
  "borra N después",
  "se borra N",
  "me saca N",
  "O borraste",
  "O corriste 20 a la derecha",
];

describe("lo que no es una orden nunca se hace solo", () => {
  it.each(NOT_ORDERS)("«%s»", (frame) => {
    for (const doc of PLANS) {
      for (const piece of piecesOf(doc)) {
        const said = frame.replace(/\bN\b/, the(piece)).replace(/\bO\b/, it_(piece));
        for (const typed of [said, plain(said)]) {
          // "Borré" sin tilde es "borre", que sí es una orden.
          if (typed !== said && /(?:borr|gir|saqu|bot|dej)é /.test(said)) continue;
          expect([typed, alone(doc, typed, [])]).toEqual([typed, null]);
          expect([typed, alone(doc, typed, [piece])]).toEqual([typed, null]);
        }
      }
    }
  });

  it("y si la IA igual contesta una orden, la revisión no la deja pasar", () => {
    const doc = kitchen();
    const check = (said: string, command: Command) =>
      judge([command], { doc, view: PLAN_VIEW, said, selected: [], lessons: [] }).problems;
    const remove: Command = { verb: "delete", id: "p1" };
    const right: Command = { verb: "move_by", id: "v1", direction: "right", mm: 200 };
    for (const said of ["borraste la puerta", "por qué borraste la puerta", "se borró la puerta"]) {
      expect([said, check(said, remove)]).not.toEqual([said, []]);
    }
    for (const said of ["la ventana está 20 a la derecha", "la ventana quedó 20 a la derecha"]) {
      expect([said, check(said, right)]).not.toEqual([said, []]);
    }
    for (const said of [
      "el maestro dice que borre la puerta",
      "me dijeron que borre la puerta",
      "habría que borrar la puerta",
      "a lo mejor borrar la puerta",
    ]) {
      expect([said, check(said, remove)]).not.toEqual([said, []]);
    }
    expect(check("la ventana está mal, córrela 20 a la derecha", right)).toEqual([]);
    expect(check("¿puede correr la ventana 20 a la derecha?", right)).toEqual([]);
    expect(check("hay que borrar la puerta", remove)).toEqual([]);
  });
});

describe("una orden de verdad con un dato que contradice al plano", () => {
  const ORDERS = [
    "borra N",
    "saca N",
    "bota N",
    "corre N 20 a la derecha",
    "corre N 20 para abajo",
    "gira N 90",
    "agranda N 20",
    "deja N de 80 de ancho",
    "pega N al muro de abajo",
  ];
  const middle = (doc: PlanDoc) => {
    const ends = Object.values(doc.walls).flatMap((wall) => [wall.a, wall.b]);
    const mid = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    return { x: mid(ends.map((at) => at.x)), y: mid(ends.map((at) => at.y)) };
  };

  /** Ninguna otra se llama parecido: "la cocina" es el artefacto antes que el recinto. */
  const onlyOne = (piece: Piece, pieces: readonly Piece[]): boolean => {
    const [head] = nameTokens(piece.name);
    return pieces.filter((other) => nameTokens(other.name)[0] === head).length === 1;
  };

  it.each(ORDERS)("lado al revés: «%s»", (frame) => {
    for (const doc of PLANS) {
      const pieces = piecesOf(doc);
      for (const piece of pieces) {
        if (!onlyOne(piece, pieces)) continue;
        const { x, y } = middle(doc);
        const wrong = [
          piece.at.x < x ? "de la derecha" : "de la izquierda",
          piece.at.y < y ? "de abajo" : "de arriba",
        ];
        for (const side of wrong) {
          const said = frame.replace(/\bN\b/, `${the(piece)} ${side}`);
          expect([said, alone(doc, said, [])]).toEqual([said, null]);
          expect([said, alone(doc, said, [piece])]).toEqual([said, null]);
        }
      }
    }
  });

  it.each(ORDERS)("estado o tamaño que no es: «%s»", (frame) => {
    for (const doc of PLANS) {
      const pieces = piecesOf(doc);
      for (const piece of pieces) {
        if (!onlyOne(piece, pieces)) continue;
        const words = ["chica", "grande", "de 7 metros", "de 5"];
        if (piece.state !== "new") words.push("nueva", "nuevo");
        if (piece.state !== "demolish") words.push("que está marcada para botar");
        if (piece.state !== "existing") words.push("existente");
        for (const word of words) {
          const said = frame.replace(/\bN\b/, `${the(piece)} ${word}`);
          expect([said, alone(doc, said, [])]).toEqual([said, null]);
        }
      }
    }
  });

  it("si el lado no calza, la revisión pregunta con lo que sí hay a ese lado", () => {
    const doc = kitchen();
    const input = { doc, view: PLAN_VIEW, selected: [], lessons: [] };
    const said = "borra la puerta de la derecha";
    const { problems, ask } = judge([{ verb: "delete", id: "p1" }], { ...input, said });
    expect(problems).not.toEqual([]);
    expect(ask?.commands).toEqual([
      { verb: "delete", id: "p1" },
      { verb: "delete", id: "p2" },
    ]);
    const fits = "borra la puerta de la izquierda";
    expect(judge([{ verb: "delete", id: "p1" }], { ...input, said: fits }).problems).toEqual([]);
  });
});

describe("con una pieza elegida", () => {
  const doc = kitchen();
  const chosen = piecesOf(doc).filter((piece) => piece.id === "e1");

  it.each([
    "borra",
    "saca",
    "borra el de la derecha",
    "corre la de arriba 20 a la derecha",
    "lo borraste",
    "lo borré",
    "se corre 20 a la derecha",
    "está 20 a la derecha",
    "te quedó 20 a la derecha",
    "mide 90 de ancho",
    "sácalo un poco",
    "bórralo después",
    "¿lo borro?",
    "déjalo de 20",
  ])("«%s» no la toca", (said) => {
    expect(alone(doc, said, chosen)).toBeNull();
  });

  it("si la IA borra la elegida cuando habló de otra, la revisión lo ve", () => {
    const input = { doc, view: PLAN_VIEW, selected: chosen, lessons: [] };
    const remove: Command = { verb: "delete", id: "e1" };
    expect(judge([remove], { ...input, said: "borra el de la derecha" }).problems).not.toEqual([]);
    expect(judge([remove], { ...input, said: "bórralo" }).problems).toEqual([]);
  });
});

describe("medidas que se podían leer de dos maneras", () => {
  const doc = kitchen();
  const check = (said: string, command: Command) =>
    judge([command], { doc, view: PLAN_VIEW, said, selected: [], lessons: [] });
  const width = (id: string, mm: number): Command => ({
    verb: "resize",
    id,
    dimension: "width",
    mm,
  });

  it("«agranda la puerta 90»: hasta 90 o 90 más", () => {
    for (const mm of [900, 1800]) {
      expect(check("agranda la puerta 90", width("p1", mm)).ask?.commands).toEqual([
        width("p1", 900),
        width("p1", 1800),
      ]);
    }
    expect(alone(doc, "agranda la puerta 90", [])).toBeNull();
    expect(alone(doc, "agranda la ventana 20", [])).toEqual([width("v1", 2000)]);
  });

  it("«la ventana de 80» dice cuál es, no cuánto correrla", () => {
    const left: Command = { verb: "move_by", id: "v1", direction: "left", mm: 800 };
    expect(check("corre la ventana de 80 a la izquierda", left).problems).not.toEqual([]);
    expect(check("ventana de 80 a la izquierda", left).problems).not.toEqual([]);
  });

  it("«ventana de 80 a la izquierda»: ofrece las dos lecturas", () => {
    const both = [width("v1", 800), { verb: "move_by", id: "v1", direction: "left", mm: 800 }];
    for (const command of [{ ...width("v1", 800), keep: "right" } as Command, width("v1", 800)]) {
      expect(check("ventana de 80 a la izquierda", command).ask?.commands).toEqual(both);
    }
  });

  it("una medida pegada al nombre tampoco dice cuánto agrandarla", () => {
    expect(alone(doc, "la puerta de 80 más ancha", [])).toBeNull();
    expect(check("la puerta de 80 más ancha", width("p1", 1700)).problems).not.toEqual([]);
  });

  it("«agranda la ventana a 90», si hoy mide 1,80, no la achica", () => {
    expect(alone(doc, "agranda la ventana a 90", [])).toBeNull();
    expect(alone(doc, "achica la puerta a 1,20", [])).toBeNull();
    expect(check("agranda la ventana a 90", width("v1", 900)).problems).not.toEqual([]);
    expect(check("achica la ventana a 90", width("v1", 900)).problems).toEqual([]);
  });

  it("«a 20» es un lugar: ni cuánto correrla ni de qué ancho dejarla", () => {
    for (const said of ["deja el refri a 20", "deja el refri 20", "baja la puerta a 2,20"]) {
      expect([said, alone(doc, said, [])]).toEqual([said, null]);
    }
    expect(check("deja el refri a 20", width("e1", 200)).problems).not.toEqual([]);
  });

  it("una cenefa que baja «a 2,20» es la altura a la que llega", () => {
    const drop: Command = { verb: "resize", id: "s1", dimension: "drop", mm: 2200 };
    expect(check("la cenefa baja a 2,20", drop).problems).not.toEqual([]);
    expect(check("baja la cenefa a 2,20", drop).problems).not.toEqual([]);
  });
});

describe("las órdenes claras siguen sin gastar IA", () => {
  it.each([
    "borra la puerta",
    "oye, la puerta bórrala, porfa",
    "saca el refri",
    "corre la puerta 20 para abajo",
    "la ventana córrela 20 a la derecha",
    "correr la ventana 20 a la derecha",
    "agranda la ventana 20",
    "la ventana 20 más ancha",
    "deja la puerta de 80 de ancho",
    "borra la puerta de la izquierda",
    "pega el refri al muro de la derecha",
  ])("«%s»", (said) => {
    expect(alone(PLANS[0]!, said, [])).toHaveLength(1);
  });
});
