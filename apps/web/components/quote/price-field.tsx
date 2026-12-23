"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

/** Precio neto de una unidad. Se guarda al salir del campo o con Enter; Escape deja lo que había. */
export function PriceField({
  label,
  saved,
  placeholder,
  save,
}: {
  label: string;
  /** Lo que puso la persona en este plano, escrito como pesos. Vacío: nada. */
  saved: string;
  placeholder: string;
  save: (text: string) => Promise<string | null>;
}) {
  const id = useId();
  const sent = useRef(saved);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  const submit = (text: string) => {
    if (text.trim() === sent.current) return setProblem(null);
    startTransition(async () => {
      try {
        const answer = await save(text);
        if (answer === null) sent.current = text.trim();
        setProblem(answer);
      } catch (error) {
        unstable_rethrow(error);
        setProblem("No pude guardarlo. Revise la conexión y pruebe de nuevo.");
      }
    });
  };

  return (
    <div className="min-w-0">
      <input
        // Al volver del servidor el campo toma lo guardado, ya escrito con puntos.
        key={saved}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={problem !== null}
        aria-describedby={problem ? id : undefined}
        aria-busy={busy}
        defaultValue={saved}
        placeholder={placeholder}
        onBlur={(event) => submit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            event.currentTarget.value = saved;
            event.currentTarget.blur();
          }
        }}
        className="border-input bg-sheet placeholder:text-ink-soft focus-visible:outline-ring aria-invalid:border-redline min-h-11 w-full rounded-lg border px-2.5 text-right text-base focus-visible:outline-3 focus-visible:outline-offset-1 aria-busy:opacity-60"
      />
      {problem ? (
        <p id={id} role="alert" className="text-redline mt-1 text-[0.8125rem]">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
