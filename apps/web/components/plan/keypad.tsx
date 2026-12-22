"use client";

import { BackspaceIcon } from "./icons";
import { press } from "./measure-input";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "back"] as const;

/** Teclado de números propio: el del iPad tapa medio plano. Las teclas miden 56 px. */
export function Keypad({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div role="group" aria-label="Números" className="grid grid-cols-3 gap-1.5">
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          aria-label={key === "back" ? "Borrar el último número" : key === "," ? "coma" : undefined}
          onClick={() => onChange(press(value, key))}
          className="bg-paper hover:bg-paper-deep active:bg-line flex h-14 min-w-14 items-center justify-center rounded-lg text-2xl font-medium tabular-nums"
        >
          {key === "back" ? <BackspaceIcon /> : key}
        </button>
      ))}
    </div>
  );
}
