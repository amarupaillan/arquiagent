import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import simple from "../../../../packages/plan-contract/fixtures/cocina-simple.json";
import { ask, messageForm } from "../../components/plan/request.ts";
import { TalkController } from "../../components/plan/voice/controller.ts";
import { createSpeechEngine, type Recognition } from "../../components/plan/voice/speech-engine.ts";
import { PenController, type PenInput } from "../../lib/ink/pen.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import { understand } from "../../lib/understand/route.ts";
import { piecesOf } from "../../lib/understand/pieces.ts";
import { kitchen, PLAN_VIEW } from "../understand/fixture.ts";

/** Lo que entienden las reglas fijas. "ia": no están seguras y lee la IA. */
async function heard(said: string, ids: string[] = [], doc: PlanDoc = kitchen()) {
  const selected = piecesOf(doc)
    .filter((piece) => ids.includes(piece.id))
    .map(({ id, type }) => ({ id, type }));
  const answer = await understand(
    { said, selected, doc, view: PLAN_VIEW, awaiting: null },
    {
      resolve: planResolver,
      apply: planApplier,
      ai: null,
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );
  return answer.kind === "ops" ? answer.commands : answer.kind === "escalate" ? "ia" : answer.kind;
}

// Fallas que hoy están: al arreglar una, su prueba pasa a `it`.

describe("frases que no son esa orden", () => {
  it.fails.each(["borraste la puerta", "por qué borraste la puerta"])(
    "«%s» es un reclamo: no borra otra puerta",
    async (said) => expect(await heard(said)).toBe("ia"),
  );
  it.fails("«está 20 a la derecha» cuenta algo: no la corre", async () =>
    expect(await heard("la ventana está 20 a la derecha")).toBe("ia"),
  );
  it.fails("«saca el refrigerador un poco» es correrlo: no lo borra", async () =>
    expect(await heard("saca el refrigerador un poco")).toBe("ia"),
  );
  it.fails("«la puerta de la derecha» no es la única puerta, que está a la izquierda", async () =>
    expect(await heard("borra la puerta de la derecha")).toBe("ia"),
  );
  it.fails("«ventana de 80 a la izquierda» puede ser su ancho: no la corre 80", async () =>
    expect(await heard("ventana de 80 a la izquierda")).not.toBeInstanceOf(Array),
  );
  it.fails("«agranda la puerta 90» no la deja de 1,80 sin preguntar", async () =>
    expect(await heard("agranda la puerta 90")).not.toBeInstanceOf(Array),
  );
  it.fails("«la cenefa baja a 2,20» es una altura: no le da 2,20 de caída", async () =>
    expect(await heard("la cenefa baja a 2,20")).not.toBeInstanceOf(Array),
  );
});

describe("voz", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  class Ear implements Recognition {
    static last: Ear;
    lang = "";
    continuous = false;
    interimResults = false;
    maxAlternatives = 0;
    onresult: Recognition["onresult"] = null;
    onerror: Recognition["onerror"] = null;
    onend: Recognition["onend"] = null;
    onspeechstart: Recognition["onspeechstart"] = null;
    start(): void {}
    stop(): void {}
    abort(): void {}
    constructor() {
      Ear.last = this;
    }
    hear(transcript: string): void {
      this.onresult?.({ results: [{ isFinal: false, 0: { transcript, confidence: 0 } }] });
    }
  }
  const setup = () => {
    const onText = vi.fn<(text: string) => void>();
    let now = 0;
    const talk = new TalkController(
      { pick: () => ({ ok: true, engine: createSpeechEngine(Ear) }), onText },
      () => now,
    );
    return { talk, onText, wait: (ms: number) => (now += ms) };
  };

  it.fails.each(["network", "aborted", "no-speech"])(
    "si se corta (%s) con algo ya entendido, no se pierde",
    (error) => {
      const { talk, onText } = setup();
      talk.press();
      Ear.last.hear("corre la puerta 50 a la derecha");
      Ear.last.onerror?.({ error });
      Ear.last.onend?.();
      const state = talk.getState();
      const kept = state.phase === "review" ? state.text : onText.mock.calls[0]?.[0];
      expect(kept).toBe("corre la puerta 50 a la derecha");
    },
  );

  it.fails("si el reconocimiento termina solo con el botón apretado, no manda la mitad", () => {
    const { talk, onText, wait } = setup();
    talk.press();
    wait(2000);
    Ear.last.hear("borra la puerta");
    Ear.last.onend?.();
    // Sigue apretando: le falta decir "de la bodega".
    expect(onText).not.toHaveBeenCalled();
  });
});

it.fails("un mensaje sin foto no espera para siempre a un servidor que no contesta", async () => {
  const signals: unknown[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    signals.push(init.signal);
    return Response.json({});
  });
  await ask("/api/planos/1/mensajes", {
    method: "POST",
    body: messageForm({ said: "agranda la bodega", photo: null, seen: "r|" }),
  });
  vi.unstubAllGlobals();
  expect(signals[0]).toBeInstanceOf(AbortSignal);
});

describe("lápiz", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());
  const read = readPlan(simple);
  if (!read.ok) throw new Error(read.detail);
  const doc = read.plan;

  it.fails("si el plano sale de la pantalla, avisa que ya no quedan trazos", () => {
    const changes: number[] = [];
    const pen = new PenController({
      matrix: () => ({ a: 0.1, b: 0, c: 0, d: 0.1, e: 100, f: 100 }),
      now: () => Date.now(),
      onReading: () => undefined,
      onChange: (strokes) => changes.push(strokes.length),
    });
    pen.configure({ doc, mode: "view", disabled: false });
    const at = (x: number): PenInput => ({
      id: 1,
      type: "pen",
      x,
      y: 260,
      pressure: 0.5,
      t: Date.now(),
    });
    pen.down(at(310));
    pen.move([at(325)], []);
    pen.up(at(340));
    pen.dispose();
    // `strokes` de la mesa se queda en 1 y "Deshacer" cree que hay un trazo que borrar.
    expect(changes.at(-1)).toBe(0);
  });
});
