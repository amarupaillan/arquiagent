"use client";

import type { CommandOption } from "@arquiagent/plan-contract";
import type { ReactNode } from "react";

import { Button } from "../ui/button";
import { CloseIcon } from "./icons";

/** Qué estuvo mal en una propuesta. Las cuatro primeras son las del registro de correcciones. */
export type WrongKind = "piece" | "direction" | "distance" | "vocabulary" | "other";
const WRONG: ReadonlyArray<[WrongKind, string]> = [
  ["piece", "La pieza"],
  ["direction", "El lado"],
  ["distance", "La medida"],
  ["vocabulary", "Entendió otra palabra"],
  ["other", "Otra cosa"],
];

/** Franja debajo del plano. Una sola a la vez: lo que hay que decidir o contestar ahora. */
function Strip({ tone, children }: { tone: "blue" | "plain" | "red"; children: ReactNode }) {
  const colours = { blue: "bg-pencil-soft", plain: "bg-paper", red: "bg-redline-soft" };
  return (
    <div
      className={`${colours[tone]} border-line relative z-10 shrink-0 border-t px-4 py-3 sm:px-5`}
    >
      {children}
    </div>
  );
}

function CloseButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onPress}
      className="hover:bg-ink/8 -my-1 flex size-12 shrink-0 items-center justify-center rounded-lg"
    >
      <CloseIcon />
    </button>
  );
}

export function ProposalStrip({ said, removes }: { said: string | null; removes: boolean }) {
  return (
    <Strip tone="blue">
      <p aria-live="polite" className="text-lg leading-snug">
        {said ? <span className="font-semibold">{said} </span> : null}
        <span className={said ? "text-ink-soft" : ""}>
          <span className="text-pencil font-semibold">Lo azul</span> es la propuesta
          {removes ? (
            <>
              {" "}
              y <span className="text-redline font-semibold">lo rojo</span> se borra
            </>
          ) : null}
          .
        </span>
      </p>
    </Strip>
  );
}

/** Una pregunta sobre el plano: se contesta tocando. */
export function QuestionStrip({
  text,
  options,
  disabled,
  onChoose,
  onClose,
}: {
  text: string;
  options: readonly CommandOption[];
  disabled: boolean;
  onChoose: (option: CommandOption) => void;
  onClose: () => void;
}) {
  return (
    <Strip tone="plain">
      <div
        role="group"
        aria-label="Pregunta"
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <p role="alert" className="min-w-56 flex-1 text-lg leading-snug font-semibold">
          {text}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {options.map((option) => (
            <Button
              key={option.label}
              type="button"
              variant="outline"
              disabled={disabled}
              className="min-h-14 px-5 text-lg"
              onClick={() => onChoose(option)}
            >
              {option.label}
            </Button>
          ))}
          <Button type="button" variant="ghost" className="min-h-14" onClick={onClose}>
            Ninguna
          </Button>
        </div>
      </div>
    </Strip>
  );
}

/** Después de "No era eso": un toque y listo, sin escribir. */
export function WrongStrip({
  onChoose,
  onClose,
}: {
  onChoose: (kind: WrongKind) => void;
  onClose: () => void;
}) {
  return (
    <Strip tone="plain">
      <div className="flex items-center gap-2">
        <p role="status" className="flex-1 text-lg leading-snug">
          <span className="font-semibold">Lo saqué. ¿Qué estaba mal?</span>{" "}
          <span className="text-ink-soft">Me sirve para no repetirlo.</span>
        </p>
        <CloseButton label="Cerrar sin contestar" onPress={onClose} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_1.7fr_1fr]">
        {WRONG.map(([kind, label]) => (
          <Button
            key={kind}
            type="button"
            variant="outline"
            className="min-h-14 px-2 text-lg"
            onClick={() => onChoose(kind)}
          >
            {label}
          </Button>
        ))}
      </div>
    </Strip>
  );
}

export function ProblemStrip({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <Strip tone="red">
      <div className="flex items-center gap-2">
        <p role="alert" className="flex-1 text-lg leading-snug">
          {text}
        </p>
        <CloseButton label="Cerrar el aviso" onPress={onClose} />
      </div>
    </Strip>
  );
}

export function NoteStrip({ children }: { children: ReactNode }) {
  return (
    <Strip tone="plain">
      <p role="status" className="text-lg leading-snug">
        {children}
      </p>
    </Strip>
  );
}

/** Aviso arriba del plano que pide algo o recuerda qué se está mirando. */
export function Banner({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="bg-ink relative z-10 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-white sm:px-5">
      <p role="status" className="min-w-40 flex-1 text-lg leading-snug font-medium">
        {text}
      </p>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}
