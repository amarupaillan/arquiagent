"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

export type Section = "equipos" | "capas" | "piezas";

const KEY = "mesa:barra-izquierda";
/** Más angosto que esto, la barra le quita mucho al plano: parte recogida. */
const PHONE_PX = 640;
const EVENT = "mesa:barra";

/** Si no se puede guardar (navegación privada), al menos vale mientras la mesa esté abierta. */
let unsaved: string | null = null;

function isOpen(): boolean {
  let kept = unsaved;
  try {
    kept ??= window.localStorage.getItem(KEY);
  } catch {
    // Sin permiso para leer: queda como viene.
  }
  return kept === null ? !(window.innerWidth < PHONE_PX) : kept === "abierta";
}

function follow(changed: () => void): () => void {
  window.addEventListener("storage", changed);
  window.addEventListener(EVENT, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(EVENT, changed);
  };
}

/** La barra de la izquierda: si está a la vista (se recuerda en este equipo) y qué tiene abierto. */
export function useLeftBar() {
  const open = useSyncExternalStore(follow, isOpen, () => true);
  const [section, setSection] = useState<Section | null>(null);
  const setOpen = useCallback((next: boolean): void => {
    const value = next ? "abierta" : "recogida";
    try {
      window.localStorage.setItem(KEY, value);
      unsaved = null;
    } catch {
      unsaved = value;
    }
    if (!next) setSection(null);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { open, setOpen, section, setSection };
}
