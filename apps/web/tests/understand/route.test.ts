import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import { describe, expect, it, vi } from "vitest";

import { understand, type UnderstandDeps } from "../../lib/understand/route.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import type { Applier, Resolver, Selected } from "../../lib/understand/types.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

const TABLE: Selected = { id: "e2", type: "equipment" };

/** Resolutor de mentira: corre equipos hacia la derecha y pregunta en las esquinas. */
const resolve: Resolver = (doc, command) => {
  if (command.verb === "snap_to") {
    return { kind: "question", text: "¿Girada o cruzada?", options: [] };
  }
  if (command.verb !== "move_by" || command.mm > 4000) {
    return { kind: "error", message: "No se puede ahí." };
  }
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

function ask(
  said: string,
  replies: ScriptedReply[] | null = [],
  taught: "mm" | null = null,
  awaiting = null,
) {
  const ai = createFakeAiProvider({ replies: replies ?? [] });
  const background = vi.fn(async () => ({ similar: [], lessons: [], knowledge: [] }));
  const deps: UnderstandDeps = {
    resolve,
    apply,
    ai: replies === null ? null : { ai, model: "claude-haiku-5-5" },
    background,
    taught: async () => taught,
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

  it("una unidad dudosa se pregunta sin IA, y sin opciones imposibles", async () => {
    const { answer, calls } = ask("300 a la derecha");
    expect(await answer).toMatchObject({
      level: "quick",
      kind: "question",
      options: [{ command: move(300) }, { command: move(3000) }],
    });
    expect(calls).toHaveLength(0);
    // 5 metros no caben (ver el resolutor de mentira), pero con una sola opción no se elige: van las dos.
    expect(await ask("5 a la derecha").answer).toMatchObject({
      options: [{ command: move(50) }, { command: move(5000) }],
    });
  });

  it("la unidad que él enseñó manda también en las reglas sin IA", async () => {
    expect(await ask("50 a la derecha", [], "mm").answer).toMatchObject({ commands: [move(50)] });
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

  it("una frase completa con su relleno no gasta IA", async () => {
    const { answer, calls } = ask("oye, el mesón córrelo unos 50 a la derecha, porfa", null);
    expect(await answer).toMatchObject({
      level: "quick",
      kind: "ops",
      commands: [move(500)],
      spent: null,
    });
    expect(calls).toHaveLength(0);
  });

  it("si solo falta cuánto, pregunta al tiro y con opciones", async () => {
    const { answer, calls } = ask("corre el mesón un poquito a la derecha", null);
    expect(await answer).toMatchObject({
      level: "quick",
      kind: "question",
      options: [{ command: move(100) }, { command: move(200) }, { command: move(500) }],
    });
    expect(calls).toHaveLength(0);
  });

  it("lo que el cálculo no permite se avisa con su mensaje, sin otra llamada a la IA", async () => {
    const { answer, calls } = ask("córrela 45 metros pa la derecha no más", [
      reply({ commands: [move(45_000)] }),
    ]);
    expect(await answer).toMatchObject({
      level: "interpret",
      kind: "cannot",
      message: "No se puede ahí.",
    });
    expect(calls).toHaveLength(1);
  });

  it("sin IA, o si no calza, pasa al lector grande", async () => {
    expect(await ask("agrega una puerta", null).answer).toEqual({
      level: "escalate",
      kind: "escalate",
      reason: "ai_unavailable",
      spent: null,
    });
    const { answer } = ask("agrega una puerta", [reply({ beyond: "agregar" })]);
    expect(await answer).toMatchObject({ level: "escalate", reason: "beyond" });
  });

  it("con el cálculo de verdad, la orden llega como operaciones y no toca el plano", async () => {
    const doc = kitchen();
    const deps: UnderstandDeps = {
      resolve: planResolver,
      apply: planApplier,
      ai: null,
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    };
    const input = { selected: [TABLE], doc, view: PLAN_VIEW, awaiting: null };
    expect(await understand({ ...input, said: "50 a la derecha" }, deps)).toMatchObject({
      level: "quick",
      kind: "ops",
      ops: [{ op: "equipment.move", id: "e2" }],
    });
    // 5 m no caben en el recinto: con dos opciones igual se pregunta.
    const unit = await understand({ ...input, said: "5 a la derecha" }, deps);
    expect(unit).toMatchObject({ kind: "question" });
    expect(doc).toEqual(kitchen());
  });
});
