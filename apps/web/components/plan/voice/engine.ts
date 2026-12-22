/** Por qué no se pudo escuchar. Cada una tiene su texto en `reasons.ts`. */
export type VoiceReason =
  | "insecure" // la dirección no tiene candado: el navegador no presta el micrófono
  | "denied" // la persona o el iPad no dieron permiso
  | "dictation_off" // el dictado del iPad está apagado
  | "no_microphone"
  | "offline"
  | "silence"
  | "not_configured" // el servidor no tiene voz a texto
  | "unsupported"
  | "failed";

export interface VoiceEvents {
  /** Fuerza de la voz, de 0 a 1. */
  onLevel(level: number): void;
  /** Lo que se va entendiendo, si el motor lo sabe antes de terminar. */
  onInterim(text: string): void;
  /** Llega una sola vez, y nunca junto con `onError`. `confidence` null: el motor no la dice. */
  onResult(text: string, confidence: number | null): void;
  onError(reason: VoiceReason): void;
}

export interface VoiceSession {
  /** Termina de escuchar y entrega lo dicho. */
  stop(): void;
  /** Suelta el micrófono sin entregar nada. */
  cancel(): void;
}

/** Un modo de pasar voz a texto. El botón no sabe cuál está usando. */
export interface VoiceEngine {
  readonly name: "speech" | "recorder";
  start(events: VoiceEvents): VoiceSession;
}

/** Deja pasar un solo final: un motor puede avisar error y después "terminé". */
export function once(events: VoiceEvents): VoiceEvents & { close(): void } {
  let open = true;
  const ending = (tell: () => void): void => {
    if (!open) return;
    open = false;
    tell();
  };
  return {
    onLevel: (level) => open && events.onLevel(Math.min(1, Math.max(0, level))),
    onInterim: (text) => open && events.onInterim(text),
    onResult: (text, confidence) => ending(() => events.onResult(text, confidence)),
    onError: (reason) => ending(() => events.onError(reason)),
    close: () => {
      open = false;
    },
  };
}
