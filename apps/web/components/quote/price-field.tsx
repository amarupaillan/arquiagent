"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { readPesos } from "../../lib/quote/money";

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
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  const submit = (input: HTMLInputElement) => {
    const text = input.value;
    // Se compara el monto con lo guardado ahora: solo mirar el campo no pisa lo que puso otra persona.
    if (readPesos(text) === readPesos(saved)) {
      input.value = saved;
      return setProblem(null);
    }
    startTransition(async () => {
      try {
        setProblem(await save(text));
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
        onBlur={(event) => submit(event.currentTarget)}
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
