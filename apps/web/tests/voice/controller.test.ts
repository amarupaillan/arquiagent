import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOLD_MS, MAX_LISTEN_MS, TalkController } from "../../components/plan/voice/controller.ts";
import type { VoiceEvents, VoiceReason } from "../../components/plan/voice/engine.ts";
import type { Picked } from "../../components/plan/voice/pick-engine.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(unavailable?: VoiceReason) {
  const sessions: Array<{ events: VoiceEvents; stop: () => void; cancel: () => void }> = [];
  const onText = vi.fn();
  const onInterim = vi.fn();
  const picks: boolean[] = [];
  const pick = (speechOff: boolean): Picked => {
    picks.push(speechOff);
    if (unavailable) return { ok: false, reason: unavailable };
    return {
      ok: true,
      engine: {
        name: "speech",
        start(events) {
          const session = { events, stop: vi.fn(), cancel: vi.fn() };
          sessions.push(session);
          return session;
        },
      },
    };
  };
  const talk = new TalkController({ pick, onText, onInterim }, () => Date.now());
  const last = () => sessions.at(-1)!;
  return { talk, sessions, last, onText, onInterim, picks, phase: () => talk.getState().phase };
}

describe("mantener apretado o tocar", () => {
  it("mantener apretado: al soltar termina y entrega el texto", () => {
    const { talk, last, onText, onInterim, phase } = setup();
    talk.press();
    expect(phase()).toBe("listening");
    last().events.onInterim("córrela");
    expect(talk.getState()).toMatchObject({ interim: "córrela" });
    expect(onInterim).toHaveBeenCalledWith("córrela");
    vi.advanceTimersByTime(HOLD_MS + 1);
    talk.release();
    expect(phase()).toBe("understanding");
    expect(last().stop).toHaveBeenCalledOnce();
    last().events.onResult(" córrela 50 a la derecha ", 0.9);
    expect(onText).toHaveBeenCalledExactlyOnceWith("córrela 50 a la derecha");
    expect(phase()).toBe("ready");
  });

  it("un toque deja escuchando; otro toque termina", () => {
    const { talk, last, phase } = setup();
    talk.press();
    vi.advanceTimersByTime(100);
    talk.release();
    expect(talk.getState()).toMatchObject({ phase: "listening", latched: true });
    talk.press();
    expect(phase()).toBe("understanding");
    talk.release();
    expect(phase()).toBe("understanding");
    expect(last().stop).toHaveBeenCalledOnce();
  });

  it("con Enter o un lector de pantalla: una acción empieza y otra termina", () => {
    const { talk, phase } = setup();
    talk.toggle();
    expect(talk.getState()).toMatchObject({ phase: "listening", latched: true });
    talk.toggle();
    expect(phase()).toBe("understanding");
  });

  it("no empieza dos veces ni mientras entiende", () => {
    const { talk, sessions } = setup();
    talk.press();
    talk.finish();
    talk.press();
    expect(sessions).toHaveLength(1);
  });
});

describe("límites y fallas", () => {
  it("avisa cuando queda poco y se detiene a los 60 segundos", () => {
    const { talk, last, phase } = setup();
    talk.toggle();
    vi.advanceTimersByTime(MAX_LISTEN_MS - 10_000);
    expect(talk.getState()).toMatchObject({ left: 10 });
    vi.advanceTimersByTime(7_000);
    expect(talk.getState()).toMatchObject({ left: 3 });
    vi.advanceTimersByTime(3_000);
    expect(phase()).toBe("understanding");
    expect(last().stop).toHaveBeenCalledOnce();
  });

  it("si nadie responde, no se queda pegado", () => {
    const { talk, last } = setup();
    talk.toggle();
    talk.finish();
    vi.advanceTimersByTime(31_000);
    expect(talk.getState()).toEqual({ phase: "failed", reason: "failed" });
    expect(last().cancel).toHaveBeenCalled();
  });

  it("sin nada dicho avisa, y se puede volver a intentar", () => {
    const { talk, last, onText, phase } = setup();
    talk.toggle();
    last().events.onResult("  ", 0.9);
    expect(talk.getState()).toEqual({ phase: "failed", reason: "silence" });
    expect(onText).not.toHaveBeenCalled();
    talk.press();
    expect(phase()).toBe("listening");
  });

  it("dice por qué no puede escuchar, sin abrir el micrófono", () => {
    const { talk, sessions } = setup("insecure");
    talk.press();
    expect(talk.getState()).toEqual({ phase: "failed", reason: "insecure" });
    expect(sessions).toHaveLength(0);
  });

  it("con el dictado apagado, el próximo intento usa el otro motor", () => {
    const { talk, last, picks } = setup();
    talk.toggle();
    last().events.onError("dictation_off");
    talk.toggle();
    expect(picks).toEqual([false, true]);
  });

  it("al salir suelta el micrófono y bota lo que llegue tarde", () => {
    const { talk, last, onText, phase } = setup();
    talk.toggle();
    const first = last();
    talk.reset();
    expect(first.cancel).toHaveBeenCalledOnce();
    talk.toggle();
    first.events.onResult("borra todo", 1);
    first.events.onError("failed");
    expect(phase()).toBe("listening");
    expect(onText).not.toHaveBeenCalled();
    talk.reset();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("revisar antes de mandar", () => {
  it("con poca seguridad no manda: lo deja corregir", () => {
    const { talk, last, onText } = setup();
    talk.toggle();
    last().events.onResult("córrela 15", 0.4);
    expect(talk.getState()).toEqual({ phase: "review", text: "córrela 15" });
    expect(onText).not.toHaveBeenCalled();
    talk.send(" córrela 50 ");
    expect(onText).toHaveBeenCalledExactlyOnceWith("córrela 50");
  });

  it("puede borrarlo sin mandar nada", () => {
    const { talk, last, onText, phase } = setup();
    talk.toggle();
    last().events.onResult("córrela 15", 0.4);
    talk.reset();
    expect(phase()).toBe("ready");
    expect(onText).not.toHaveBeenCalled();
  });

  it("si el motor no dice cuán seguro está, se manda", () => {
    const { talk, last, onText } = setup();
    talk.toggle();
    last().events.onResult("súbela 10", null);
    expect(onText).toHaveBeenCalledWith("súbela 10");
  });
});
