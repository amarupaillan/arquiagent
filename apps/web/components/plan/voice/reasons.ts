import type { VoiceReason } from "./engine.ts";

const KEYBOARD = "Mientras tanto, toque donde se escribe y use el micrófono del teclado del iPad.";

/** Qué pasó y qué puede hacer, en palabras simples. */
export const REASON_TEXT: Readonly<Record<VoiceReason, { what: string; todo: string }>> = {
  insecure: {
    what: "Desde esta dirección el iPad no presta el micrófono.",
    todo: `Para hablar hay que entrar por la dirección que lleva candado. ${KEYBOARD}`,
  },
  denied: {
    what: "No tengo permiso para usar el micrófono.",
    todo: `Toque el botón de la página, junto a la dirección, y permita el micrófono. ${KEYBOARD}`,
  },
  dictation_off: {
    what: "El dictado del iPad está apagado.",
    todo: "Actívelo en Ajustes, General, Teclado, Activar Dictado. Después vuelva a tocar Hablar.",
  },
  no_microphone: {
    what: "No encuentro ningún micrófono.",
    todo: "Revise que esté conectado y que otra app no lo esté usando.",
  },
  offline: {
    what: "No hay conexión.",
    todo: "Revise el wifi y vuelva a tocar Hablar.",
  },
  silence: {
    what: "No escuché nada.",
    todo: "Acérquese un poco al iPad y vuelva a intentarlo.",
  },
  not_configured: {
    what: "La voz todavía no está conectada en el computador.",
    todo: KEYBOARD,
  },
  unsupported: {
    what: "Este navegador no sabe escuchar.",
    todo: KEYBOARD,
  },
  failed: {
    what: "Algo falló al escuchar.",
    todo: "Vuelva a tocar Hablar.",
  },
};
