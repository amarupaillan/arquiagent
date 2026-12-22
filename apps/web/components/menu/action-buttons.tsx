"use client";

import { unstable_rethrow } from "next/navigation";
import { type ReactNode, useId, useRef, useState, useTransition } from "react";

import { Button } from "../ui/button";

/** Devuelve el problema en palabras simples, o null si quedó hecho. */
export type PlanAction = () => Promise<string | null>;

function useAction(action: PlanAction) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      try {
        setProblem(await action());
      } catch (error) {
        unstable_rethrow(error);
        setProblem("No pude hacerlo. Revise la conexión y pruebe de nuevo.");
      }
    });
  return { problem, busy, run, clear: () => setProblem(null) };
}

/** Botón que hace algo de inmediato y dice si no pudo. */
export function ActionButton({
  action,
  label,
  primary = false,
  children,
}: {
  action: PlanAction;
  label: string;
  /** Lo principal de la página, en su tamaño grande. */
  primary?: boolean;
  children: ReactNode;
}) {
  const { problem, busy, run } = useAction(action);
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant={primary ? "default" : "outline"}
        size={primary ? "lg" : "default"}
        aria-label={label}
        disabled={busy}
        onClick={run}
        className={primary ? "w-full" : "min-h-11 w-full px-3 text-sm"}
      >
        {children}
      </Button>
      {problem ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-2.5 text-[0.8125rem]">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Botón que pregunta antes. El rojo queda para lo que no se puede deshacer. */
export function ConfirmButton({
  action,
  label,
  title,
  text,
  confirm,
  danger = false,
  className,
  children,
}: {
  action: PlanAction;
  label: string;
  title: string;
  text: string;
  confirm: string;
  danger?: boolean;
  className: string;
  children: ReactNode;
}) {
  const { problem, busy, run, clear } = useAction(action);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        className={className}
        onClick={() => {
          clear();
          dialog.current?.showModal();
        }}
      >
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        className="bg-sheet text-ink shadow-lift m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl p-5 backdrop:bg-black/40"
      >
        <h2 id={`${id}-title`} className="text-[1.0625rem] font-semibold break-words">
          {title}
        </h2>
        <p id={`${id}-text`} className="text-ink-soft mt-1.5">
          {text}
        </p>
        {problem ? (
          <p role="alert" className="bg-redline-soft text-redline mt-3 rounded-lg p-3">
            {problem}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="text-sm"
            onClick={() => dialog.current?.close()}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant={danger ? "destructive" : "default"}
            className="text-sm"
            disabled={busy}
            onClick={run}
          >
            {confirm}
          </Button>
        </div>
      </dialog>
    </>
  );
}
