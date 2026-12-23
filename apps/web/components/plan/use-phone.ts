"use client";

import { useSyncExternalStore } from "react";

/** Más angosto que esto es un teléfono: el `sm` de los estilos. */
export const PHONE_PX = 640;

function subscribe(change: () => void): () => void {
  window.addEventListener("resize", change);
  return () => window.removeEventListener("resize", change);
}

/** true: el panel de abajo parte recogido, y las listas tapan el plano. */
export const usePhone = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => window.innerWidth < PHONE_PX,
    () => false,
  );
