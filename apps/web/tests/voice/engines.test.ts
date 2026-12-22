import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VoiceEvents } from "../../components/plan/voice/engine.ts";
import { spaceIsTaken } from "../../components/plan/voice/keys.ts";
import { pickEngine, type VoiceSupport } from "../../components/plan/voice/pick-engine.ts";
import { REASON_TEXT } from "../../components/plan/voice/reasons.ts";
import {
  createRecorderEngine,
  type Recording,
  transcribeOnServer,
} from "../../components/plan/voice/recorder-engine.ts";
import {
  createSpeechEngine,
  type Recognition,
  type RecognitionEvent,
} from "../../components/plan/voice/speech-engine.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const listener = () => ({
  onLevel: vi.fn<VoiceEvents["onLevel"]>(),
  onInterim: vi.fn<VoiceEvents["onInterim"]>(),
  onResult: vi.fn<VoiceEvents["onResult"]>(),
  onError: vi.fn<VoiceEvents["onError"]>(),
});

class FakeRecognition implements Recognition {
  static last: FakeRecognition;
  static broken = false;
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  onspeechstart: Recognition["onspeechstart"] = null;
  start = vi.fn(() => {
    if (FakeRecognition.broken) throw new Error("ya estaba escuchando");
  });
  stop = vi.fn();
  abort = vi.fn();
  constructor() {
    FakeRecognition.last = this;
  }
  hear(...parts: Array<[text: string, final: boolean, confidence?: number]>): void {
    const results: RecognitionEvent["results"] = parts.map(([transcript, isFinal, c = 0]) => ({
      isFinal,
      0: { transcript, confidence: c },
    }));
    this.onresult?.({ results });
  }
}

describe("reconocimiento del navegador", () => {
  const start = () => {
    const events = listener();
    const session = createSpeechEngine(FakeRecognition).start(events);
    return { events, session, recognition: FakeRecognition.last };
  };
  afterEach(() => {
    FakeRecognition.broken = false;
  });

  it("escucha en español de Chile y muestra lo que va entendiendo", () => {
    const { events, session, recognition } = start();
    expect(recognition).toMatchObject({ lang: "es-CL", continuous: true, interimResults: true });
    recognition.hear(["córrela", false]);
    recognition.hear(["córrela 50 ", true, 0.9], [" a la derecha", true, 0.7]);
    expect(events.onInterim.mock.calls).toEqual([["córrela"], ["córrela 50 a la derecha"]]);
    session.stop();
    recognition.onend?.();
    // La seguridad de una frase es la de su parte más dudosa.
    expect(events.onResult).toHaveBeenCalledExactlyOnceWith("córrela 50 a la derecha", 0.7);
  });

  it("Safari puede terminar sin marcar nada como final: igual se entrega", () => {
    const { events, session, recognition } = start();
    recognition.hear(["súbela 10", false]);
    session.stop();
    vi.advanceTimersByTime(3000);
    recognition.onend?.();
    expect(events.onResult).toHaveBeenCalledExactlyOnceWith("súbela 10", null);
  });

  it.each([
    ["not-allowed", "denied"],
    ["service-not-allowed", "dictation_off"],
    ["audio-capture", "no_microphone"],
    ["network", "offline"],
    ["no-speech", "silence"],
    ["otra-cosa", "failed"],
  ])("el error %s se cuenta como %s, una sola vez", (error, reason) => {
    const { events, recognition } = start();
    recognition.onerror?.({ error });
    recognition.onend?.();
    expect(events.onError).toHaveBeenCalledExactlyOnceWith(reason);
    expect(events.onResult).not.toHaveBeenCalled();
  });

  it("si no puede partir, avisa; si se cancela, calla", () => {
    FakeRecognition.broken = true;
    expect(start().events.onError).toHaveBeenCalledWith("failed");
    FakeRecognition.broken = false;
    const { events, session, recognition } = start();
    session.cancel();
    recognition.onend?.();
    expect(recognition.abort).toHaveBeenCalled();
    expect(events.onResult).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("grabar y mandar", () => {
  const recording = (audio = new Blob(["voz"], { type: "audio/mp4" })) => ({
    finish: vi.fn(async () => audio),
    close: vi.fn(),
  });
  const run = (mic: Recording | Error, text = "súbela 10") => {
    const events = listener();
    const transcribe = vi.fn(async () => ({ ok: true as const, text }));
    const session = createRecorderEngine({
      open: async (onLevel) => {
        if (mic instanceof Error) throw mic;
        onLevel(7);
        return mic;
      },
      transcribe,
    }).start(events);
    return { events, session, transcribe };
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("suelta el micrófono y entrega el texto", async () => {
    const mic = recording();
    const { events, session } = run(mic);
    session.stop();
    await settle();
    expect(events.onLevel).toHaveBeenCalledWith(1);
    expect(events.onResult).toHaveBeenCalledExactlyOnceWith("súbela 10", null);
    expect(mic.close).toHaveBeenCalled();
  });

  it("cancelar suelta el micrófono y no manda el audio", async () => {
    const mic = recording();
    const { events, session, transcribe } = run(mic);
    session.cancel();
    await settle();
    expect(mic.close).toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
    expect(events.onError).not.toHaveBeenCalled();
  });

  it("un audio vacío no se manda", async () => {
    const { events, session, transcribe } = run(recording(new Blob([])));
    session.stop();
    await settle();
    expect(events.onError).toHaveBeenCalledWith("silence");
    expect(transcribe).not.toHaveBeenCalled();
  });

  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "no_microphone"],
    ["OtroError", "failed"],
  ])("%s se cuenta como %s", async (name, reason) => {
    const { events } = run(Object.assign(new Error("x"), { name }));
    await settle();
    expect(events.onError).toHaveBeenCalledExactlyOnceWith(reason);
  });

  it("el servidor recibe el audio con su tipo, y cada respuesta se entiende", async () => {
    const audio = new Blob(["voz"], { type: "audio/webm;codecs=opus" });
    const signal = new AbortController().signal;
    const reply = (response: Response | Error) => {
      const fetcher = vi.fn(async () => {
        if (response instanceof Error) throw response;
        return response;
      });
      vi.stubGlobal("fetch", fetcher);
      return fetcher;
    };
    const fetcher = reply(Response.json({ text: "hola" }));
    expect(await transcribeOnServer("p1", audio, signal)).toEqual({ ok: true, text: "hola" });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/transcribe?project_id=p1&language=es",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "audio/webm;codecs=opus" },
      }),
    );
    reply(Response.json({}, { status: 503 }));
    expect(await transcribeOnServer("p1", audio, signal)).toMatchObject({
      reason: "not_configured",
    });
    reply(Response.json({}, { status: 500 }));
    expect(await transcribeOnServer("p1", audio, signal)).toMatchObject({ reason: "failed" });
    reply(new Error("sin red"));
    expect(await transcribeOnServer("p1", audio, signal)).toMatchObject({ reason: "offline" });
  });
});

describe("elegir cómo escuchar", () => {
  const all: VoiceSupport = {
    secure: true,
    online: true,
    recognition: FakeRecognition,
    recorder: true,
  };
  const pick = (support: Partial<VoiceSupport>, options = {}) => {
    const picked = pickEngine(
      { ...all, ...support },
      { projectId: "p1", speechOff: false, ...options },
    );
    return picked.ok ? picked.engine.name : picked.reason;
  };

  it("prefiere el navegador y, si no puede, graba", () => {
    expect(pick({})).toBe("speech");
    expect(pick({ recognition: null })).toBe("recorder");
    expect(pick({}, { speechOff: true })).toBe("recorder");
    expect(pick({}, { speechOff: true, projectId: undefined })).toBe("speech");
    expect(pick({ recognition: null, recorder: false })).toBe("unsupported");
    expect(pick({ recognition: null }, { projectId: undefined })).toBe("unsupported");
  });

  it("sin candado o sin conexión lo dice antes de intentar", () => {
    expect(pick({ secure: false })).toBe("insecure");
    expect(pick({ online: false })).toBe("offline");
    expect(REASON_TEXT.insecure.todo).toContain("candado");
    expect(REASON_TEXT.insecure.todo).toContain("teclado");
  });
});

describe("barra espaciadora", () => {
  const element = (found: boolean, more: object = {}) =>
    ({ closest: () => (found ? {} : null), isContentEditable: false, ...more }) as never;

  it("no molesta al escribir ni en otro botón", () => {
    expect(spaceIsTaken(element(true), null)).toBe(true);
    expect(spaceIsTaken(element(false, { isContentEditable: true }), null)).toBe(true);
    expect(spaceIsTaken(element(false), null)).toBe(false);
    expect(spaceIsTaken(null, null)).toBe(false);
    const own = element(true);
    expect(spaceIsTaken(own, own)).toBe(false);
  });
});
