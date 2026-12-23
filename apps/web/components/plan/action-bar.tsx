"use client";

import type { ReactNode } from "react";

import { CheckIcon, KeyboardIcon, LeftBarIcon, ThumbDownIcon, UndoIcon } from "./icons";

interface ActionBarProps {
  /** Trae de vuelta la barra de la izquierda. Sin esto, ya está a la vista. */
  onTools?: (() => void) | undefined;
  /** Botón de hablar, al medio. Sin él, uno para escribir el cambio. */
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
 * Hablar y decidir, siempre abajo del dibujo y en el mismo orden. Las herramientas van en la barra de
 * la izquierda. "No era eso" aparece al final, antes de "Está bien", y no corre a las demás. Lo que no
 * cabe en una línea baja a otra.
 */
export function ActionBar(props: ActionBarProps) {
  return (
    <div className="flex shrink-0 justify-center px-2 pt-1.5 pb-2">
      <div
        role="toolbar"
        aria-label="Acciones"
        className="glass relative z-20 flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl p-1.5"
      >
        {props.onTools ? (
          <BarButton
            label="Herramientas"
            name="Mostrar las herramientas y las capas"
            onPress={props.onTools}
          >
            <LeftBarIcon out />
          </BarButton>
        ) : null}
        <BarButton
          label="Deshacer"
          disabled={props.disabled || !props.canUndo}
          onPress={props.onUndo}
        >
          <UndoIcon />
        </BarButton>
        <Divider />
        {props.talk ?? (
          <button
            type="button"
            onClick={props.onWrite}
            className="bg-ink hover:bg-ink/85 flex min-h-13 items-center justify-center gap-2 rounded-lg px-5 font-medium whitespace-nowrap text-white"
          >
            <KeyboardIcon />
            Escribir un cambio
          </button>
        )}
        <Divider />
        <span className="flex gap-0.5">
          {props.pending ? (
            <BarButton label="No era eso" disabled={props.disabled} onPress={props.onWrong}>
              <ThumbDownIcon />
            </BarButton>
          ) : null}
          <button
            type="button"
            disabled={props.disabled || !props.pending}
            onClick={props.onAccept}
            className="bg-pencil hover:bg-pencil/88 disabled:text-ink-soft flex min-h-13 items-center justify-center gap-1.5 rounded-lg px-3 sm:px-4 font-medium whitespace-nowrap text-white disabled:bg-transparent disabled:opacity-60"
          >
            <CheckIcon />
            Está bien
          </button>
        </span>
      </div>
    </div>
  );
}

const Divider = () => <span aria-hidden="true" className="bg-ink/12 mx-1 h-8 w-px max-sm:hidden" />;

/** Botón de la barra: ícono y palabra. También sirve para el del lápiz (`pressed`). */
export function BarButton({
  label,
  name,
  title,
  disabled,
  pressed,
  expanded,
  onPress,
  children,
}: {
  label: string;
  /** Cómo se dice completo, si la palabra sola no alcanza. */
  name?: string;
  title?: string | undefined;
  disabled?: boolean;
  pressed?: boolean;
  /** Abre algo al lado: si está abierto. */
  expanded?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-label={name}
      title={title}
      onClick={onPress}
      className={`flex min-h-13 min-w-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs sm:min-w-15 sm:px-1.5 font-medium whitespace-nowrap disabled:opacity-40 ${
        pressed || expanded
          ? "bg-ink text-white"
          : "text-ink-soft enabled:hover:bg-ink/6 enabled:hover:text-ink"
      }`}
    >
      {children}
      {label}
    </button>
  );
}
