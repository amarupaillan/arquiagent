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
