"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const KEY = "arquiagent.no-recordar";

const read = (): string => {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    // Sin almacenamiento (navegación privada) se vuelve a preguntar otro día.
    return "";
  }
};

/** Frase que conviene recordar, si todavía no dijo que no. La respuesta queda en este equipo. */
export function useLesson(text: string | null): { lesson: string | null; drop: () => void } {
  const dropped = useSyncExternalStore(
    () => () => undefined,
    read,
    () => null,
  );
  const [now, setNow] = useState<string | null>(null);
  const drop = useCallback(() => {
    if (text === null) return;
    setNow(text);
    try {
      window.localStorage.setItem(KEY, [...read().split("\n").filter(Boolean), text].join("\n"));
    } catch {
      // Queda igual sin mostrarse hasta que cierre la página.
    }
  }, [text]);
  const hidden =
    text === null || dropped === null || now === text || dropped.split("\n").includes(text);
  return { lesson: hidden ? null : text, drop };
}
