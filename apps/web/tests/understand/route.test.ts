import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import { describe, expect, it, vi } from "vitest";

import { understand, type UnderstandDeps } from "../../lib/understand/route.ts";
import type { Applier, Resolver, Selected } from "../../lib/understand/types.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

const TABLE: Selected = { id: "e2", type: "equipment" };

/** Resolutor de mentira: corre equipos hacia la derecha y pregunta en las esquinas. */
const resolve: Resolver = (doc, command) => {
  if (command.verb === "snap_to") {
    return { kind: "question", text: "¿Girada o cruzada?", options: [] };
  }
  if (command.verb !== "move_by") return { kind: "error", message: "No se puede ahí." };
  const at = doc.equipment[command.id]!.position;
  const position = { x: at.x + command.mm, y: at.y };
  return {
    kind: "ops",
    ops: [{ op: "equipment.move", id: command.id, position }],
    said: `Corrí ${command.mm}.`,
  };
};
const apply: Applier = (doc, ops) => {
  const next = structuredClone(doc);
  for (const op of ops) {
    if (op.op !== "equipment.move") return null;
    next.equipment[op.id]!.position = op.position;
  }
  return next;
};

function ask(said: string, replies: ScriptedReply[] | null = [], awaiting = null) {
  const ai = createFakeAiProvider({ replies: replies ?? [] });
  const background = vi.fn(async () => ({ similar: [], lessons: [], knowledge: [] }));
  const deps: UnderstandDeps = {
    resolve,
    apply,
    ai: replies === null ? null : { ai, model: "claude-haiku-5-5" },
    background,
  };
  const input = { said, selected: [TABLE], doc: kitchen(), view: PLAN_VIEW, awaiting };
  return { answer: understand(input, deps), calls: ai.calls, background };
}
const reply = (more: object): ScriptedReply => ({
  output: { commands: [], question: null, beyond: null, confidence: 0.9, ...more },
});
const move = (mm: number) => ({ verb: "move_by", id: "e2", direction: "right", mm });

describe("understand", () => {
  it("lo claro se resuelve sin IA ni leer lo aprendido", async () => {
    const { answer, calls, background } = ask("50 a la derecha");
    expect(await answer).toEqual({
      level: "quick",
      kind: "ops",
      ops: [{ op: "equipment.move", id: "e2", position: { x: 1700, y: 350 } }],
      said: "Corrí 500.",
      commands: [move(500)],
      spent: null,
    });
    expect(calls).toHaveLength(0);
    expect(background).not.toHaveBeenCalled();
  });

  it("deshacer es un control, no una orden", async () => {
    expect(await ask("deshaz").answer).toMatchObject({ kind: "control", action: "undo" });
  });

  it("lo demás va al modelo chico y dice quién respondió", async () => {
    const { answer } = ask("córrela 50 pa la derecha no más", [reply({ commands: [move(500)] })]);
    expect(await answer).toMatchObject({ level: "interpret", kind: "ops", spent: { calls: 1 } });
  });

  it("la segunda orden parte de donde dejó la primera", async () => {
    const { answer } = ask("50 a la derecha y después 20 más a la derecha", [
      reply({ commands: [move(500), move(200)] }),
    ]);
    expect(await answer).toMatchObject({
      ops: [{ position: { x: 1700 } }, { position: { x: 1900 } }],
      said: "Corrí 500. Corrí 200.",
    });
  });

  it("la pregunta del cálculo llega a la persona, con la orden que la causó", async () => {
    const snap = { verb: "snap_to", id: "e2", target: { kind: "corner" }, angle: 45 };
    const { answer } = ask("tírala a la esquina a 45", [reply({ commands: [snap] })]);
    expect(await answer).toMatchObject({
      level: "interpret",
      kind: "question",
      text: "¿Girada o cruzada?",
      commands: [snap],
    });
  });

  it("una frase con varias órdenes no se hace a medias", async () => {
    const snap = { verb: "snap_to", id: "e2", target: { kind: "corner" }, angle: 45 };
    const { answer } = ask("50 a la derecha y a la esquina a 45", [
      reply({ commands: [move(500), snap] }),
    ]);
    expect(await answer).toMatchObject({ level: "escalate", kind: "escalate" });
  });

  it("si se entendió pero no se puede, lo dice", async () => {
    expect(await ask("bórrala").answer).toMatchObject({
      level: "quick",
      kind: "cannot",
      message: "No se puede ahí.",
    });
  });

  it("sin IA, o si no calza, pasa al lector grande", async () => {
    expect(await ask("agrega un muro", null).answer).toEqual({
      level: "escalate",
      kind: "escalate",
      reason: "ai_unavailable",
      spent: null,
    });
    const { answer } = ask("agrega un muro", [reply({ beyond: "agregar" })]);
    expect(await answer).toMatchObject({ level: "escalate", reason: "beyond" });
  });
});
