"use client";

import type { ReactNode } from "react";

import { CheckIcon, KeyboardIcon, MagnetIcon, ThumbDownIcon, UndoIcon } from "./icons";

interface ActionBarProps {
  /** Botón del lápiz. Sin él, su lugar queda vacío. */
  pencil?: ReactNode;
  /** Botón de la librería. Sin él, su lugar queda vacío. */
  library?: ReactNode;
  /** Botón de hablar, al medio. Sin él, uno para escribir el cambio. */
  talk?: ReactNode;
  /** Al arrastrar, la pieza se pega sola. Sin esto, no hay nada que arrastrar. */
  magnet?: { on: boolean; set: (on: boolean) => void } | undefined;
  pending: boolean;
  canUndo: boolean;
  disabled: boolean;
  onUndo: () => void;
  onWrong: () => void;
  onAccept: () => void;
  onWrite: () => void;
}

/**
 * Las herramientas, siempre abajo del dibujo y en el mismo orden. "No era eso" aparece al final, antes
 * de "Está bien", y no corre a las demás. Lo que no cabe en una línea baja a otra.
 */
export function ActionBar(props: ActionBarProps) {
  return (
    <div className="flex shrink-0 justify-center px-2 pt-1.5 pb-2">
      <div
        role="toolbar"
        aria-label="Acciones"
        className="glass relative z-20 flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl p-1.5"
      >
        <BarButton
          label="Deshacer"
          disabled={props.disabled || !props.canUndo}
          onPress={props.onUndo}
        >
          <UndoIcon />
        </BarButton>
        {props.pencil}
        {props.library}
        {props.magnet ? (
          <BarButton
            label={props.magnet.on ? "Preciso" : "Libre"}
            title={
              props.magnet.on
                ? "Al arrastrar se pega a los muros y gira de a 15 grados"
                : "Se arrastra sin imán y gira de a 1 grado"
            }
            name={props.magnet.on ? "Preciso, con imán" : "Libre, sin imán"}
            onPress={() => props.magnet?.set(!props.magnet.on)}
          >
            <MagnetIcon off={!props.magnet.on} />
          </BarButton>
        ) : null}
        <Divider />
        {props.talk ?? (
          <button
            type="button"
            onClick={props.onWrite}
            className="bg-ink hover:bg-ink/85 flex min-h-13 items-center justify-center gap-2 rounded-lg px-5 font-medium whitespace-nowrap text-on-ink"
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
            className="bg-pencil hover:bg-pencil/88 disabled:text-ink-soft flex min-h-13 items-center justify-center gap-1.5 rounded-lg px-3 sm:px-4 font-medium whitespace-nowrap text-on-ink disabled:bg-transparent disabled:opacity-60"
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
  onPress,
  children,
}: {
  label: string;
  /** Cómo se dice completo, si la palabra sola no alcanza. */
  name?: string;
  title?: string;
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
      aria-label={name}
      title={title}
      onClick={onPress}
      className={`flex min-h-13 min-w-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs sm:min-w-15 sm:px-1.5 font-medium whitespace-nowrap disabled:opacity-40 ${
        pressed
          ? "bg-ink text-on-ink"
          : "text-ink-soft enabled:hover:bg-ink/6 enabled:hover:text-ink"
      }`}
    >
      {children}
      {label}
    </button>
  );
}
