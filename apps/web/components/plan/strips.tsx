"use client";

import { type ReactNode, useState } from "react";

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

export function ProposalStrip({
  said,
  blue,
  removes,
  demolishes,
}: {
  said: string | null;
  /** Hay algo dibujado en azul. */
  blue: boolean;
  removes: boolean;
  demolishes: boolean;
}) {
  const red = removes ? "se borra" : demolishes ? "se bota" : null;
  return (
    <Strip tone="blue">
      <p aria-live="polite" className="text-lg leading-snug">
        {said ? <span className="font-semibold">{said} </span> : null}
        <span className={said ? "text-ink-soft" : ""}>
          {blue || !red ? (
            <>
              <span className="text-pencil font-semibold">Lo azul</span> es la propuesta
              {red ? " y " : "."}
            </>
          ) : null}
          {red ? (
            <>
              <span className="text-redline font-semibold">{blue ? "lo rojo" : "Lo rojo"}</span>{" "}
              {red}.
            </>
          ) : null}
        </span>
      </p>
    </Strip>
  );
}

/** Una pregunta sobre el plano: se contesta tocando. */
export function QuestionStrip<Option extends { label: string }>({
  heard,
  text,
  options,
  close = "Ninguna",
  disabled,
  onChoose,
  onClose,
}: {
  /** Lo que se le escuchó: así se nota si el problema es que oí mal. */
  heard?: string | undefined;
  text: string;
  options: readonly Option[];
  close?: string;
  disabled: boolean;
  onChoose: (option: Option) => void;
  onClose: () => void;
}) {
  return (
    <Strip tone="plain">
      <div
        role="group"
        aria-label="Pregunta"
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <div role="alert" className="min-w-56 flex-1 text-lg leading-snug">
          {heard ? <p className="text-ink-soft">«{heard}»</p> : null}
          <p className="font-semibold">{text}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {options.map((option, index) => (
            <Button
              key={`${index}-${option.label}`}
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
            {close}
          </Button>
        </div>
      </div>
    </Strip>
  );
}

const THINGS = ["Mesón", "Cocina", "Horno", "Refrigerador", "Lavaplatos", "Campana"] as const;

/** Dibujó un rectángulo: falta saber qué es. */
export function PlaceStrip({
  text,
  disabled,
  onName,
  onClose,
}: {
  text: string;
  disabled: boolean;
  onName: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <Strip tone="plain">
      <div className="flex items-center gap-2">
        <p role="alert" className="flex-1 text-lg leading-snug font-semibold">
          {text}
        </p>
        <CloseButton label="Borrar lo dibujado" onPress={onClose} />
      </div>
      <form
        className="mt-2 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) onName(name.trim());
        }}
      >
        {THINGS.map((thing) => (
          <Button
            key={thing}
            type="button"
            variant="outline"
            disabled={disabled}
            className="min-h-14 px-4 text-lg"
            onClick={() => onName(thing)}
          >
            {thing}
          </Button>
        ))}
        <span className="flex min-w-64 flex-1 gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Otro nombre</span>
            <input
              value={name}
              maxLength={120}
              autoComplete="off"
              placeholder="Otro: escriba el nombre"
              onChange={(event) => setName(event.target.value)}
              className="border-input placeholder:text-ink-soft focus-visible:outline-ring bg-sheet h-14 w-full rounded-lg border px-3 text-lg focus-visible:outline-3 focus-visible:outline-offset-1"
            />
          </label>
          <Button type="submit" size="lg" disabled={disabled || name.trim() === ""}>
            Poner
          </Button>
        </span>
      </form>
    </Strip>
  );
}

/** Corrigió lo mismo varias veces: se le pregunta una vez si conviene recordarlo. */
export function LessonStrip({
  text,
  problem,
  onRemember,
  onDrop,
}: {
  text: string;
  problem: string | null;
  onRemember: () => void;
  onDrop: () => void;
}) {
  return (
    <Strip tone="plain">
      <div
        role="group"
        aria-label="Algo para recordar"
        className="flex flex-wrap items-center gap-3"
      >
        <p className="min-w-56 flex-1 text-lg leading-snug">
          <span className="font-semibold">¿Lo recuerdo para la próxima?</span> {text}
          {problem ? <span className="text-redline block">{problem}</span> : null}
        </p>
        <div className="flex gap-2">
          <Button type="button" className="min-h-14 px-6 text-lg" onClick={onRemember}>
            Recordar
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-14 px-6 text-lg"
            onClick={onDrop}
          >
            No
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
      <div role="status" className="text-lg leading-snug">
        {children}
      </div>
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
