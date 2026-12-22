import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemoryCorrections } from "../../lib/corrections/store.ts";
import { OrderBody, type OrderContext, takeOrder } from "../../lib/understand/order.ts";
import { planApplier } from "../../lib/understand/resolver.ts";
import type { Resolver } from "../../lib/understand/types.ts";
import { correction, moveBy, NOW, ORG_A, ORG_B } from "../corrections/fixture.ts";
import { kitchen } from "./fixture.ts";

afterEach(() => vi.restoreAllMocks());

const context: OrderContext = {
  orgId: ORG_A,
  userId: "44444444-4444-4444-8444-444444444444",
  planId: "33333333-3333-4333-8333-333333333333",
  revisionId: null,
  doc: kitchen(),
  awaiting: "proposal",
};
const resolve: Resolver = (doc, command) => {
  if (command.verb !== "move_by") return { kind: "error", message: "No se puede." };
  const { x, y } = doc.equipment[command.id]!.position;
  const step = command.direction === "left" ? -command.mm : command.mm;
  return {
    kind: "ops",
    ops: [{ op: "equipment.move", id: command.id, position: { x: x + step, y } }],
    said: "Corrí el mesón.",
  };
};
const body = (said: string, more: object = {}): OrderBody =>
  OrderBody.parse({ said, selected: ["e2"], seen: "r|", ...more });

function order(said: string, replies: ScriptedReply[] = [], more: object = {}) {
  const ai = createFakeAiProvider({ replies });
  const store = createMemoryCorrections(() => NOW);
  const run = () =>
    takeOrder(body(said, more), context, {
      resolve,
      apply: planApplier,
      ai: { ai, model: "claude-haiku-5-5" },
      corrections: store,
      lessons: async () => ["Habla en centímetros."],
      skills: async () => ["# Guía"],
      now: () => NOW,
    });
  return { run, store, calls: ai.calls };
}
const reply = (command: object): ScriptedReply => ({
  output: { commands: [command], question: null, beyond: null, confidence: 0.9 },
  usage: { inputTokens: 900, outputTokens: 40 },
});

describe("takeOrder", () => {
  it("deja anotado lo que se pidió y lo que se entendió, pendiente", async () => {
    const { run, store } = order("50 a la derecha");
    const result = await run();
    expect(result).toMatchObject({ ok: true, answer: { level: "quick", kind: "ops" } });
    expect(await store.list(ORG_A)).toMatchObject([
      {
        id: (result as { correction_id: string }).correction_id,
        surface: "plan",
        outcome: "pending",
        asked: {
          transcript: "50 a la derecha",
          selected: [{ id: "e2", type: "equipment", label: "mesón" }],
        },
        context: { entity_types: ["equipment"] },
        agent: { model: "reglas", understood: "Corrí el mesón.", command: moveBy("right") },
      },
    ]);
  });

  it("le pasa a la IA lo aprendido de su organización, y solo de ella", async () => {
    const { run, store, calls } = order("córrela 50 hacia la calle a la izquierda", [
      reply(moveBy("left")),
    ]);
    const mine = correction("córrela 20 hacia la calle", { right: moveBy("left", 200) });
    await store.add(mine);
    await store.add(
      correction("córrela 30 hacia la calle ajena", { right: moveBy("up"), org_id: ORG_B }),
    );
    await run();
    expect(calls[0]?.system).toContain("# Guía");
    expect(calls[0]?.prompt).toContain("córrela 20 hacia la calle");
    expect(calls[0]?.prompt).toContain("Habla en centímetros.");
    expect(calls[0]?.prompt).not.toContain("ajena");
    expect((await store.list(ORG_A)).at(-1)).toMatchObject({
      agent: { model: "claude-haiku-5-5", skills: ["corregir-plano"], similar_ids: [mine.id] },
      cost: { input_tokens: 900, output_tokens: 40 },
    });
  });

  it("los controles y lo que escala no se anotan", async () => {
    const undo = order("deshaz");
    expect(await undo.run()).toMatchObject({ answer: { action: "undo" }, correction_id: null });
    expect(await undo.store.list(ORG_A)).toEqual([]);
  });

  it("contestando una pregunta, un sí no acepta la propuesta", async () => {
    const { run } = order("sí", [], { asked: "¿Lo giro?" });
    expect(await run()).toMatchObject({ answer: { kind: "escalate" } });
    expect(await order("sí").run()).toMatchObject({ answer: { action: "accept" } });
  });

  it("si no se puede anotar, igual responde", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { run, store } = order("50 a la derecha");
    store.add = () => Promise.reject(new Error("disco lleno"));
    expect(await run()).toMatchObject({ answer: { kind: "ops" }, correction_id: null });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("correction_not_saved"));
  });

  it("rechaza piezas que ya no están y pedidos mal formados", async () => {
    expect(await order("x", [], { selected: ["zz"] }).run()).toEqual({
      ok: false,
      code: "UNKNOWN_PIECE",
    });
    for (const bad of [{ said: "  " }, { said: "x".repeat(2001) }, { said: "x", org_id: ORG_B }]) {
      expect(OrderBody.safeParse({ seen: "", ...bad }).success).toBe(false);
    }
  });

  it("aplicar conserva lo que trae la versión 2 del plano", () => {
    const doc = kitchen();
    const move = { op: "equipment.move", id: "e2", position: { x: 1300, y: 350 } } as const;
    const next = planApplier(doc, [move]);
    expect(next?.equipment.e2?.position.x).toBe(1300);
    expect(next?.spaces).toEqual(doc.spaces);
    expect(next?.level).toEqual(doc.level);
    expect(planApplier(doc, [{ ...move, id: "zz" }])).toBeNull();
  });
});
