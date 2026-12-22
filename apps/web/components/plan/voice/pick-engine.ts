import type { VoiceEngine, VoiceReason } from "./engine.ts";
import { createRecorderEngine, openMicrophone, transcribeOnServer } from "./recorder-engine.ts";
import { createSpeechEngine, type RecognitionClass } from "./speech-engine.ts";

/** Lo que hay en este navegador, para elegir cómo escuchar. */
export interface VoiceSupport {
  secure: boolean;
  online: boolean;
  recognition: RecognitionClass | null;
  recorder: boolean;
}

export type Picked = { ok: true; engine: VoiceEngine } | { ok: false; reason: VoiceReason };

/** Se mira cada vez que toca el botón: el wifi y los permisos cambian. */
export function readSupport(): VoiceSupport {
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionClass;
    webkitSpeechRecognition?: RecognitionClass;
  };
  return {
    secure: window.isSecureContext,
    online: navigator.onLine,
    recognition: scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null,
    // Sin candado, `mediaDevices` ni siquiera existe.
    recorder: typeof MediaRecorder !== "undefined" && typeof navigator.mediaDevices !== "undefined",
  };
}

/**
 * Primero el reconocimiento del navegador, que muestra el texto al hablar; si no está o el iPad lo
 * tiene apagado, grabar y mandar al servidor. `projectId`: sin él no se puede grabar.
 */
export function pickEngine(
  support: VoiceSupport,
  options: { projectId?: string | undefined; speechOff: boolean },
): Picked {
  if (!support.secure) return { ok: false, reason: "insecure" };
  if (!support.online) return { ok: false, reason: "offline" };
  const { projectId } = options;
  const recorder =
    support.recorder && projectId
      ? createRecorderEngine({
          open: openMicrophone,
          transcribe: (audio, signal) => transcribeOnServer(projectId, audio, signal),
        })
      : null;
  if (support.recognition && !(options.speechOff && recorder)) {
    return { ok: true, engine: createSpeechEngine(support.recognition) };
  }
  return recorder ? { ok: true, engine: recorder } : { ok: false, reason: "unsupported" };
}
