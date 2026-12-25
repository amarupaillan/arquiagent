"use client";

import { type ReactNode, useId, useState } from "react";

import type { Reading, ScaleChoice } from "../../../lib/imports/contract";
import { Button } from "../../ui/button";
import { metres } from "../format";
import type { Point } from "../geometry";
import { typedLength } from "./edits";

const RATIOS = [10, 20, 25, 50, 75, 100, 125, 200, 250, 500];
const UNITS = [
  ["mm", "Milímetros"],
  ["cm", "Centímetros"],
  ["m", "Metros"],
  ["in", "Pulgadas"],
  ["ft", "Pies"],
] as const;

export const FIELD =
  "border-input bg-sheet focus-visible:outline-ring min-h-12 w-full rounded-lg border px-3 text-base focus-visible:outline-3 focus-visible:outline-offset-1";

/** La escala, bien a la vista. Es lo que decide si el plano queda con sus medidas de verdad. */
export function ScaleSummary({
  reading,
  settled,
  busy,
  onConfirm,
  onWrong,
}: {
  reading: Reading;
  /** El lector está seguro, o la persona ya la confirmó. */
  settled: boolean;
  busy: boolean;
  onConfirm: () => void;
  onWrong: () => void;
}) {
  const { scale } = reading;
  if (!scale) {
    return (
      <div className="bg-doubt-soft text-doubt space-y-3 rounded-lg p-3">
        <p className="text-base font-semibold">Falta la escala</p>
        <p>El archivo no dice a qué tamaño está dibujado. Muéstreme una medida que conozca.</p>
        <Button type="button" className="w-full" disabled={busy} onClick={onWrong}>
          Indicar una medida
        </Button>
      </div>
    );
  }
  return (
    <div className={`space-y-2 rounded-lg p-3 ${settled ? "bg-paper-deep" : "bg-doubt-soft"}`}>
      <p className="text-lg leading-snug font-semibold">{scale.text}</p>
      {settled ? null : (
        <p className="text-doubt">No estoy seguro de esta escala. ¿El tamaño está bien?</p>
      )}
      <div className="flex flex-wrap gap-2">
        {settled ? null : (
          <Button type="button" disabled={busy} onClick={onConfirm}>
            Sí, está bien
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={onWrong}>
          La escala está mal
        </Button>
      </div>
    </div>
  );
}

/** Cambiar la escala: con dos puntos y una medida, o eligiéndola si se sabe. */
export function ScaleEditor({
  reading,
  points,
  hasChanges,
  onScale,
  onClear,
  onCancel,
}: {
  reading: Reading;
  points: readonly Point[];
  hasChanges: boolean;
  onScale: (scale: ScaleChoice) => void;
  onClear: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const field = useId();
  const [a, b] = points;
  const typed = typedLength(text);
  const apart = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const together = a !== undefined && b !== undefined && apart < 1e-3;
  const now = reading.scale && apart > 0 ? metres(apart * reading.scale.mm_per_unit) : null;
  const step = !a
    ? "Toque en el dibujo una punta de una medida que conozca, por ejemplo un muro."
    : !b
      ? "Ahora toque la otra punta."
      : together
        ? "Los dos puntos quedaron en el mismo lugar. Toque de nuevo."
        : "¿Cuánto mide de una punta a la otra?";

  return (
    <div className="border-ink space-y-4 rounded-lg border p-3">
      <div className="space-y-3">
        <p className="text-base font-semibold">Dígame una medida que conozca</p>
        <p aria-live="polite">{step}</p>
        {a && b && !together ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!typed) return;
              onScale({ kind: "measure", a: [a.x, a.y], b: [b.x, b.y], mm: typed.mm });
            }}
          >
            <label htmlFor={field} className="block font-medium">
              Medida en metros
            </label>
            <input
              id={field}
              value={text}
              inputMode="decimal"
              autoComplete="off"
              maxLength={16}
              placeholder="Ej.: 3,20"
              onChange={(event) => setText(event.target.value)}
              className={`${FIELD} text-xl`}
            />
            <p className="text-ink-soft min-h-5" aria-live="polite">
              {typed
                ? `Entiendo ${metres(typed.mm)} metros.`
                : text.trim() !== ""
                  ? "No entiendo esa medida. Escríbala así: 3,20"
                  : now
                    ? `Con la escala de ahora mide ${now} m.`
                    : ""}
            </p>
            <Button type="submit" disabled={!typed} className="w-full">
              Usar esta medida
            </Button>
          </form>
        ) : null}
        {a ? (
          <Button type="button" variant="outline" className="w-full" onClick={onClear}>
            Marcar los puntos de nuevo
          </Button>
        ) : null}
      </div>

      {reading.scale_by === null ? null : (
        <details className="group">
          <summary className="flex min-h-12 cursor-pointer items-center font-medium underline underline-offset-4">
            {reading.scale_by === "ratio"
              ? "Sé a qué escala está impreso"
              : "Sé en qué unidad está dibujado"}
          </summary>
          <div className="flex flex-wrap gap-2 pt-1">
            {reading.scale_by === "ratio"
              ? RATIOS.map((n) => (
                  <Choice
                    key={n}
                    picked={reading.scale?.ratio === n}
                    onPick={() => onScale({ kind: "ratio", n })}
                  >
                    1:{n}
                  </Choice>
                ))
              : UNITS.map(([unit, name]) => (
                  <Choice key={unit} picked={false} onPick={() => onScale({ kind: "unit", unit })}>
                    {name}
                  </Choice>
                ))}
          </div>
        </details>
      )}

      {hasChanges ? (
        <p className="text-doubt">
          Con otra escala leo todo de nuevo y se pierden sus correcciones.
        </p>
      ) : null}
      <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>
        Volver sin cambiar la escala
      </Button>
    </div>
  );
}

function Choice({
  picked,
  onPick,
  children,
}: {
  picked: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={`min-h-12 min-w-16 rounded-lg border px-3 text-base font-medium ${
        picked ? "bg-ink border-ink text-on-ink" : "border-input bg-sheet hover:bg-paper-deep"
      }`}
    >
      {children}
    </button>
  );
}
