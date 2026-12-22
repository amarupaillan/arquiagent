import { once, type VoiceEngine, type VoiceReason } from "./engine.ts";

/** Micrófono abierto y grabando. */
export interface Recording {
  /** Termina y entrega el audio. */
  finish(): Promise<Blob>;
  /** Suelta el micrófono. Se puede llamar más de una vez. */
  close(): void;
}
export type Transcription = { ok: true; text: string } | { ok: false; reason: VoiceReason };

export interface RecorderParts {
  open(onLevel: (level: number) => void): Promise<Recording>;
  transcribe(audio: Blob, signal: AbortSignal): Promise<Transcription>;
}

/** Graba y manda el audio a `/api/transcribe`. No muestra texto hasta el final. */
export function createRecorderEngine({ open, transcribe }: RecorderParts): VoiceEngine {
  return {
    name: "recorder",
    start(listener) {
      const events = once(listener);
      const abort = new AbortController();
      let stop: () => void = () => undefined;
      const stopped = new Promise<void>((resolve) => {
        stop = resolve;
      });

      const run = async (): Promise<void> => {
        const recording = await open((level) => events.onLevel(level));
        try {
          await stopped;
          if (abort.signal.aborted) return;
          const audio = await recording.finish();
          // Se suelta el micrófono antes de esperar al servidor.
          recording.close();
          if (audio.size === 0) return events.onError("silence");
          const result = await transcribe(audio, abort.signal);
          if (result.ok) events.onResult(result.text, null);
          else events.onError(result.reason);
        } finally {
          recording.close();
        }
      };
      run().catch((error: unknown) => events.onError(microphoneReason(error)));

      return {
        stop,
        cancel() {
          events.close();
          abort.abort();
          stop();
        },
      };
    },
  };
}

function microphoneReason(error: unknown): VoiceReason {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "NotReadableError") return "no_microphone";
  return "failed";
}

/** Micrófono real, con la fuerza de la voz medida 10 veces por segundo. */
export async function openMicrophone(onLevel: (level: number) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const chunks: Blob[] = [];
  let context: AudioContext | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const close = (): void => {
    clearInterval(timer);
    for (const track of stream.getTracks()) track.stop();
    if (context && context.state !== "closed") void context.close();
  };
  try {
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = ({ data }) => {
      if (data.size > 0) chunks.push(data);
    };
    recorder.start();

    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, value) => sum + value * value, 0) / samples.length;
      // Una voz normal queda cerca de 0,1: se estira para que la barra se note.
      onLevel(Math.sqrt(power) * 6);
    }, 100);

    return {
      close,
      finish: () =>
        new Promise((resolve) => {
          const done = (): void => resolve(new Blob(chunks, { type: recorder.mimeType }));
          if (recorder.state === "inactive") return done();
          recorder.onstop = done;
          recorder.stop();
        }),
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** Manda el audio al servidor. Nunca reintenta solo: cada intento se cobra. */
export async function transcribeOnServer(
  projectId: string,
  audio: Blob,
  signal: AbortSignal,
): Promise<Transcription> {
  let response: Response;
  try {
    response = await fetch(`/api/transcribe?project_id=${projectId}&language=es`, {
      method: "POST",
      headers: { "Content-Type": audio.type || "audio/mp4" },
      body: audio,
      signal,
    });
  } catch {
    return { ok: false, reason: "offline" };
  }
  const body = (await response.json().catch(() => null)) as { text?: unknown } | null;
  if (response.ok && typeof body?.text === "string") return { ok: true, text: body.text };
  return { ok: false, reason: response.status === 503 ? "not_configured" : "failed" };
}
