"use client";

import { useEffect } from "react";

/**
 * Pregunta antes de cerrar o recargar mientras algo se está guardando. En el iPad el navegador puede
 * no preguntar: por eso, además, lo que ya se mandó llega igual (`keepalive`, en `request.ts`).
 */
export function useLeaving(saving: boolean): void {
  useEffect(() => {
    if (!saving) return;
    const stay = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [saving]);
}
