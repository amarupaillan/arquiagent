"use client";

import { useEffect } from "react";

/** Con el teclado del iPad abierto, la app ocupa solo lo que queda libre. */
export function useKeyboardHeight(): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const fit = (): void => {
      if (Math.abs(view.scale - 1) > 0.05) return;
      root.style.setProperty("--app-height", `${Math.round(view.height)}px`);
      window.scrollTo(0, 0);
    };
    fit();
    view.addEventListener("resize", fit);
    return () => {
      view.removeEventListener("resize", fit);
      root.style.removeProperty("--app-height");
    };
  }, []);
}
