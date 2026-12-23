"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

/** Pasa la línea al otro grupo: la app supone cuál es por el nombre, y puede equivocarse. */
export function GroupButton({
  label,
  move,
  children,
}: {
  label: string;
  move: () => Promise<string | null>;
  children: string;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  return (
    <>
      <button
        type="button"
        aria-label={label}
        disabled={busy}
        onClick={() =>
          startTransition(async () => {
            try {
              setProblem(await move());
            } catch (error) {
              unstable_rethrow(error);
              setProblem("No pude hacerlo. Revise la conexión y pruebe de nuevo.");
            }
          })
        }
        className="text-ink-soft hover:text-ink -ml-1 inline-flex min-h-11 items-center px-1 text-[0.8125rem] underline underline-offset-2 disabled:opacity-60"
      >
        {children}
      </button>
      {problem ? (
        <p role="alert" className="text-redline text-[0.8125rem]">
          {problem}
        </p>
      ) : null}
    </>
  );
}
