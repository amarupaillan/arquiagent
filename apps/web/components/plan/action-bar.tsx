"use client";

import type { ReactNode } from "react";

import { CheckIcon, KeyboardIcon, ThumbDownIcon, UndoIcon } from "./icons";

interface ActionBarProps {
  /** Botón del lápiz. Sin él, su lugar queda vacío. */
  pencil?: ReactNode;
  /** Botón de hablar, grande y al medio. Sin él, uno para escribir el cambio. */
  talk?: ReactNode;
  pending: boolean;
  canUndo: boolean;
  disabled: boolean;
  onUndo: () => void;
  onWrong: () => void;
  onAccept: () => void;
  onWrite: () => void;
}

/**
 * Las cosas que más se usan, siempre abajo y siempre en el mismo lugar. "No era eso" aparece y se va,
 * pero no corre a las demás. Lo que no cabe en una línea baja a otra: nunca queda un botón sobre otro.
 */
export function ActionBar(props: ActionBarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Acciones"
      className="bg-sheet border-line relative z-20 flex shrink-0 flex-wrap items-center justify-center gap-2 border-t px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-4"
    >
      <div className="flex min-w-max flex-1 items-center gap-1 sm:gap-2">
        <BarButton
          label="Deshacer"
          disabled={props.disabled || !props.canUndo}
          onPress={props.onUndo}
        >
          <UndoIcon />
        </BarButton>
        {props.pending ? (
          <BarButton label="No era eso" disabled={props.disabled} onPress={props.onWrong}>
            <ThumbDownIcon />
          </BarButton>
        ) : null}
        <div className="ml-auto">{props.pencil}</div>
      </div>
      <div className="flex min-w-max justify-center">
        {props.talk ?? (
          <button
            type="button"
            onClick={props.onWrite}
            className="bg-ink hover:bg-ink/88 flex min-h-16 items-center justify-center gap-2 rounded-full px-6 text-lg font-semibold whitespace-nowrap text-white sm:px-10"
          >
            <KeyboardIcon />
            Escribir un cambio
          </button>
        )}
      </div>
      <div className="flex min-w-max flex-1 items-center justify-end gap-1 sm:gap-2">
        {props.talk ? (
          <BarButton label="Escribir" onPress={props.onWrite}>
            <KeyboardIcon />
          </BarButton>
        ) : null}
        <button
          type="button"
          disabled={props.disabled || !props.pending}
          onClick={props.onAccept}
          className="bg-pencil hover:bg-pencil/88 disabled:bg-paper-deep disabled:text-ink-soft flex min-h-14 items-center justify-center gap-2 rounded-xl px-4 text-lg font-semibold whitespace-nowrap text-white sm:px-7"
        >
          <CheckIcon />
          Está bien
        </button>
      </div>
    </div>
  );
}

/** Botón de la barra: ícono y palabra. También sirve para el del lápiz (`pressed`). */
export function BarButton({
  label,
  disabled,
  pressed,
  onPress,
  children,
}: {
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onPress}
      className={`flex min-h-14 min-w-14 flex-col items-center justify-center rounded-xl px-2 text-base leading-tight font-medium whitespace-nowrap disabled:opacity-45 lg:flex-row lg:gap-2 lg:px-4 ${
        pressed ? "bg-ink text-white" : "hover:bg-paper-deep"
      }`}
    >
      {children}
      {label}
    </button>
  );
}
