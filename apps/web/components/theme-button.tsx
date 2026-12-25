"use client";

import { useEffect, useSyncExternalStore } from "react";

import { chooseTheme, currentTheme, onTheme, paintBar } from "../lib/theme";

/** Pasa toda la app, y con ella el plano, de negro a blanco y de vuelta. */
export function ThemeButton({ labelled = false }: { labelled?: boolean }) {
  const theme = useSyncExternalStore(onTheme, currentTheme, () => "dark" as const);
  useEffect(paintBar, [theme]);
  const next = theme === "dark" ? "light" : "dark";
  const text = next === "light" ? "Fondo blanco" : "Fondo negro";
  return (
    <button
      type="button"
      aria-label={labelled ? undefined : text}
      title={text}
      onClick={() => chooseTheme(next)}
      className={`text-ink-soft hover:bg-ink/6 hover:text-ink flex shrink-0 items-center rounded-lg font-medium ${
        labelled ? "min-h-11 gap-2.5 px-2.5" : "size-12 justify-center"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={labelled ? "size-4.5" : "size-5.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" />
      </svg>
      {labelled ? text : null}
    </button>
  );
}
