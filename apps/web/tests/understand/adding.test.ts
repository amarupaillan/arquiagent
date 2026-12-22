import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import type { Command } from "@arquiagent/plan-contract";
import { describe, expect, it, vi } from "vitest";

import type { NewPiece, Said } from "../../lib/library/add.ts";
import { type InterpretInput, interpretCommand } from "../../lib/understand/interpret.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

const command = { verb: "raw", ops: [] } as unknown as Command;
const DONE: Said = { kind: "commands", commands: [command] };
const south = { kind: "wall", wall_id: "w1" };

/** La respuesta de la IA, y lo que llega a quien pone las piezas. */
async function run(
  said: string,
  adds: object[],
  {
    answer = DONE,
    more = {},
    hook = true,
    ...input
  }: Partial<InterpretInput> & {
    answer?: Said | null;
    more?: object;
    hook?: boolean;
  } = {},
) {
  const reply: ScriptedReply = {
    output: { commands: [], add: adds, question: null, beyond: null, confidence: 0.9, ...more },
    usage: { inputTokens: 1, outputTokens: 1 },
  };
  const ai = createFakeAiProvider({ replies: [reply, reply] });
  const add = vi.fn(async (pieces: readonly NewPiece[]): Promise<Said | null> =>
    pieces.length > 0 ? answer : null,
  );
  const result = await interpretCommand(
    { said, selected: [], doc: kitchen(), view: PLAN_VIEW, similar: [], lessons: [], ...input },
    { ai, model: "claude-haiku-5-5", ...(hook ? { add } : {}) },
  );
  return { result, pieces: add.mock.calls[0]?.[0], calls: ai.calls };
}

describe("agregar con la IA chica", () => {
  it("lo que pidió pasa a quien sabe dónde cabe", async () => {
    const { result, pieces } = await run("falta una mesa pizzera de 1,40 en la pared de arriba", [
      { what: "mesa pizzera", kind: "counter", width: 1400, place: south },
    ]);
    expect(result).toMatchObject({ kind: "commands", commands: [command] });
    expect(pieces).toMatchObject([
      { what: "mesa pizzera", kind: "counter", width: 1400, place: south },
    ]);
  });

  it("varias a la vez, aunque las nombre en plural", async () => {
    const one = { what: "freidora", kind: "fryer", place: south };
    expect((await run("pon dos freidoras en el muro de arriba", [one, one])).pieces).toHaveLength(
      2,
    );
  });

  it("pregunta o dice que no cabe con las palabras del programa", async () => {
    const adds = [{ what: "freidora", kind: "fryer", place: { kind: "unsaid" } }];
    const answers: Said[] = [
      { kind: "question", text: "¿Dónde pongo «Freidora»?", options: [] },
      { kind: "cannot", message: "No hay espacio ahí para «Freidora»." },
    ];
    for (const answer of answers) {
      expect((await run("necesitamos una freidora", adds, { answer })).result).toMatchObject(
        answer,
      );
    }
  });

  it("un lugar que no dijo queda por preguntar", async () => {
    const add = { what: "freidora", kind: "fryer" };
    for (const place of [south, { kind: "beside", id: "e2" }]) {
      const { pieces } = await run("quiero una freidora", [{ ...add, place }]);
      expect(pieces?.[0]?.place).toEqual({ kind: "unsaid" });
    }
  });

  it.each<[string, string, object]>([
    ["una medida inventada", "pon una freidora de 40 al muro", { width: 600 }],
    ["una pieza que no nombró", "pon algo en el muro", {}],
    ["un punto que no marcó", "pon una freidora acá", { place: { kind: "here" } }],
    [
      "un muro que no existe",
      "pon una freidora en el muro",
      { place: { kind: "wall", wall_id: "z" } },
    ],
    ["algo que no pidió", "la freidora está muy lejos del muro", {}],
    ["algo que pidió no hacer", "no pongas una freidora en el muro", {}],
    ["una pregunta", "¿cabe una freidora en el muro?", {}],
  ])("no acepta %s", async (_, said, more) => {
    const { result, pieces, calls } = await run(said, [
      { what: "freidora", kind: "fryer", place: south, ...more },
    ]);
    expect(pieces).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({ kind: "escalate", reason: "invalid" });
  });

  const fryer = { what: "freidora", kind: "fryer" };
  it.each<[string, string, object[]]>([
    [
      "el muro del otro lado",
      "pon una freidora en la pared de abajo",
      [{ ...fryer, place: south }],
    ],
    [
      "al lado de otra pieza",
      "pon una freidora al lado del refrigerador",
      [{ ...fryer, place: { kind: "beside", id: "e2" } }],
    ],
    ["dos si pidió una", "pon una freidora en el muro", Array(2).fill({ ...fryer, place: south })],
    ["una si pidió dos", "pon dos freidoras en el muro", [{ ...fryer, place: south }]],
    ["una cantidad que no dijo", "pon freidoras en el muro", [{ ...fryer, place: south }]],
    [
      "una medida que puede ser otra",
      "pon una freidora de 300 en el muro",
      [{ ...fryer, width: 300, place: south }],
    ],
  ])("no acepta %s", async (_, said, adds) => {
    const doc = kitchen();
    const [any] = Object.values(doc.equipment);
    doc.equipment.fridge = { ...any!, id: "fridge", label: "Refrigerador" };
    const { result, pieces } = await run(said, adds, { doc });
    expect(pieces).toBeUndefined();
    expect(result).toMatchObject({ kind: "escalate", reason: "invalid" });
  });

  const one = (what: string, more: object = {}) => ({
    what,
    kind: "unknown",
    place: south,
    ...more,
  });
  it.each<[string, object[], Partial<InterpretInput>?]>([
    ["pon un lavafondos y un lavamanos en el muro", [one("lavafondos"), one("lavamanos")]],
    ["pon un horno combi y un horno pizzero al muro", [one("horno combi"), one("horno pizzero")]],
    [
      "pon una freidora al lado de la campana y otra en el muro",
      [one("freidora"), one("freidora")],
    ],
    ["pon un par de freidoras en el muro", [one("freidora"), one("freidora")]],
    ["falta una repisa de 120 por 25 en el muro", [one("repisa", { width: 1200, depth: 250 })]],
    ["falta un mesón de 3,80 en el muro", [one("mesón", { width: 3800 })]],
    [
      "dos",
      [one("freidora"), one("freidora")],
      { asked: "pon freidoras en el muro. ¿Cuántas freidoras quiere?" },
    ],
  ])("«%s» se entiende sin rechazos", async (said, adds, more = {}) => {
    const { pieces, calls } = await run(said, adds, more);
    expect(pieces).toHaveLength(adds.length);
    expect(calls).toHaveLength(1);
  });

  it("si pidió una y otra más, no se pierde la segunda", async () => {
    const said = "pon una freidora al lado de la campana y otra en el muro";
    expect((await run(said, [one("freidora")])).pieces).toBeUndefined();
  });

  it("el recinto que nombra al pasar no cambia la pieza de la que habla", async () => {
    const doc = kitchen();
    doc.equipment.sink = { ...doc.equipment.e2!, id: "sink", label: "Lavafondos" };
    doc.equipment.stove = { ...doc.equipment.e2!, id: "stove", label: "cocina 6 platos" };
    const adds = [{ ...fryer, place: { kind: "beside", id: "sink" } }];
    const { pieces } = await run("pon una freidora al lado del lavaplatos de la cocina", adds, {
      doc,
    });
    expect(pieces?.[0]?.place).toMatchObject({ kind: "beside", id: "sink" });
  });

  it("al medio, solo si lo dijo", async () => {
    const adds = [{ ...fryer, place: { kind: "middle" } }];
    expect((await run("quiero una freidora", adds)).pieces?.[0]?.place).toEqual({ kind: "unsaid" });
    expect((await run("quiero una freidora al medio", adds)).pieces?.[0]?.place).toEqual({
      kind: "middle",
    });
  });

  it("entre dos que se llaman igual pregunta, salvo que haya dicho o elegido cuál", async () => {
    const doc = kitchen();
    doc.equipment.twin = { ...doc.equipment.e2!, id: "twin", position: { x: 1000, y: 2500 } };
    const adds = [{ ...fryer, place: { kind: "beside", id: "e2" } }];
    const { label } = doc.equipment.e2!;
    const at = async (said: string, more = {}) =>
      (await run(said, adds, { doc, ...more })).pieces?.[0]?.place.kind;
    expect(await at(`pon una freidora al lado de ${label}`)).toBe("unsaid");
    expect(await at(`pon una freidora al lado de ${label} de la derecha`)).toBe("beside");
    expect(await at(`pon una freidora a la derecha de ${label}`)).toBe("unsaid");
    expect(await at(`pon otra freidora al lado de ${label}`)).toBe("unsaid");
  });

  it("la respuesta a una pregunta completa lo que había pedido", async () => {
    const { pieces } = await run(
      "60 por 50",
      [{ what: "máquina rara", kind: "unknown", width: 600, depth: 500, place: south }],
      { asked: "pon una máquina rara en el muro de arriba. ¿Cuánto mide de ancho y de fondo?" },
    );
    expect(pieces).toMatchObject([{ width: 600, depth: 500, place: south }]);
  });

  it("agregar y además cambiar otra cosa, o sin quien lo ponga, es del lector grande", async () => {
    const add = { what: "freidora", kind: "fryer", place: south };
    const said = "pon una freidora en el muro y borra el mesón";
    const remove = { commands: [{ verb: "delete", id: "e2" }] };
    for (const options of [{ more: remove }, { hook: false }, { answer: null }]) {
      expect((await run(said, [add], options)).result).toMatchObject({
        kind: "escalate",
        reason: "beyond",
      });
    }
  });
});
