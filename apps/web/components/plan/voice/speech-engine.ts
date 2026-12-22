import { once, type VoiceEngine, type VoiceReason } from "./engine.ts";

/** La parte del reconocimiento del navegador que se usa. TypeScript no la trae con prefijo. */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export interface RecognitionEvent {
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript: string; confidence: number };
  }>;
}
export type RecognitionClass = new () => Recognition;

const REASONS: Readonly<Record<string, VoiceReason>> = {
  "not-allowed": "denied",
  "service-not-allowed": "dictation_off",
  "audio-capture": "no_microphone",
  network: "offline",
  "no-speech": "silence",
};
const QUIET = 0.25;
const LOUD = 0.8;
/** Si el navegador no avisa que terminó, se entrega lo que ya se había entendido. */
const STOP_GRACE_MS = 3000;

/**
 * Reconocimiento de voz del propio navegador. Muestra lo que va entendiendo y no pasa por nuestro
 * servidor, pero el navegador puede mandar el audio a su fabricante (Apple en el iPad).
 */
export function createSpeechEngine(Recognizer: RecognitionClass): VoiceEngine {
  return {
    name: "speech",
    start(listener) {
      const events = once(listener);
      const recognition = new Recognizer();
      recognition.lang = "es-CL";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let heard = "";
      let confidence: number | null = null;
      let calm: ReturnType<typeof setTimeout> | undefined;
      let grace: ReturnType<typeof setTimeout> | undefined;
      const quiet = (): void => {
        clearTimeout(calm);
        clearTimeout(grace);
      };
      // El navegador no dice qué tan fuerte habla: la barra sube cuando entiende algo.
      const loud = (): void => {
        events.onLevel(LOUD);
        clearTimeout(calm);
        calm = setTimeout(() => events.onLevel(QUIET), 300);
      };
      const deliver = (): void => {
        quiet();
        events.onResult(heard, confidence);
      };

      recognition.onspeechstart = loud;
      recognition.onresult = ({ results }) => {
        const parts = Array.from(results);
        heard = parts
          .map((part) => part[0]?.transcript.trim() ?? "")
          .filter(Boolean)
          .join(" ");
        // 0 significa que el navegador no la calcula, no que esté seguro de haberse equivocado.
        const known = parts.flatMap((part) =>
          part.isFinal && part[0] && part[0].confidence > 0 ? [part[0].confidence] : [],
        );
        confidence = known.length > 0 ? Math.min(...known) : null;
        loud();
        events.onInterim(heard);
      };
      recognition.onerror = ({ error }) => {
        quiet();
        events.onError(REASONS[error] ?? "failed");
      };
      recognition.onend = deliver;

      events.onLevel(QUIET);
      try {
        recognition.start();
      } catch {
        events.onError("failed");
      }
      return {
        stop() {
          grace = setTimeout(deliver, STOP_GRACE_MS);
          recognition.stop();
        },
        cancel() {
          quiet();
          events.close();
          recognition.abort();
        },
      };
    },
  };
}
