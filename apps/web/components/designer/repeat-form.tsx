"use client";

import type { PartShape } from "@arquiagent/ops-schema";
import { useState } from "react";

type Along = NonNullable<PartShape["repeat"]>["along"];

const WAYS = [
  ["z", "Hacia arriba"],
  ["x", "A lo ancho"],
  ["y", "Hacia el frente"],
] as const satisfies readonly (readonly [Along, string])[];

const FIELD =
  "border-ink/14 min-h-10 w-full rounded-lg border bg-field px-2 pointer-coarse:min-h-12";

interface Props {
  repeat: PartShape["repeat"] | null;
  disabled: boolean;
  /** `gap` en mm. false: no caben en la pieza. */
  onRepeat: (along: Along, count: number, gap: number) => boolean;
}

/** Varias iguales con una separación exacta entre una y otra. */
export function RepeatForm({ repeat, disabled, onRepeat }: Props) {
  const [along, setAlong] = useState<Along>(repeat?.along ?? "z");
  const [count, setCount] = useState(String(repeat?.count ?? 3));
  const [gap, setGap] = useState(String((repeat?.gap ?? 300) / 10).replace(".", ","));
  const [over, setOver] = useState(false);
  const times = Number(count);
  const mm = Math.round(Number(gap.replace(",", ".")) * 10);
  const fine = Number.isInteger(times) && times >= 1 && times <= 60 && mm >= 0 && mm <= 10_000;

  return (
    <form
      aria-label="Repetir"
      className="border-ink/14 mt-1.5 grid grid-cols-2 gap-1.5 border-t pt-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (fine) setOver(!onRepeat(along, times, mm));
      }}
    >
      <label>
        Cuántas
        <input
          inputMode="numeric"
          className={FIELD}
          value={count}
          onChange={(event) => setCount(event.target.value)}
        />
      </label>
      <label>
        Espacio (cm)
        <input
          inputMode="decimal"
          className={FIELD}
          value={gap}
          onChange={(event) => setGap(event.target.value)}
        />
      </label>
      <select
        aria-label="Hacia dónde"
        className={FIELD}
        value={along}
        onChange={(event) => setAlong(event.target.value as Along)}
      >
        {WAYS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={disabled || !fine}
        className="border-ink/14 min-h-10 rounded-lg border bg-field px-2 font-medium disabled:opacity-40 pointer-coarse:min-h-12"
      >
        Repetir
      </button>
      {over ? (
        <p role="alert" className="col-span-2">
          No caben en la pieza. Ponga menos o menos espacio.
        </p>
      ) : null}
    </form>
  );
}
