import Link from "next/link";
import type { ReactNode } from "react";

import { ThemeButton } from "../theme-button";
import { BackIcon, PanelIcon } from "./icons";

export type Space = "plano" | "maqueta" | "render";

const NAMES: Record<Space, string> = { plano: "Plano", maqueta: "Maqueta", render: "Render" };

/** Cabecera de la mesa: de qué plano se trata, cómo se mira, y los archivos. */
export function DeskHeader({
  name,
  meta,
  space,
  onSpace,
  onPanel,
  quote,
  children,
}: {
  name: string;
  meta: readonly string[];
  space: Space;
  /** null: este plano todavía no tiene maqueta. */
  onSpace: ((space: Space) => void) | null;
  /** El panel del lado está escondido: botón para traerlo de vuelta. */
  onPanel: (() => void) | null;
  /** Dónde está su lista de equipos con precios. null: todavía no hay plano. */
  quote: string | null;
  children: ReactNode;
}) {
  return (
    <header className="bg-chrome border-line relative border-b z-20 flex min-h-15 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 sm:px-3">
      <div className="flex min-w-[min(9rem,100%)] flex-1 items-center gap-1">
        <Link
          href="/planos"
          aria-label="Mis planos"
          className="text-ink-soft hover:bg-ink/6 hover:text-ink flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-lg px-2 font-medium"
        >
          <BackIcon />
          <span className="max-lg:hidden">Mis planos</span>
        </Link>
        <span aria-hidden="true" className="text-line-strong max-lg:hidden">
          /
        </span>
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="truncate leading-tight font-semibold">{name}</h1>
          <p className="text-ink-soft truncate text-sm leading-tight">{meta.join(" · ")}</p>
        </div>
      </div>
      <div
        role="group"
        aria-label="Plano, maqueta o render"
        className="seg max-sm:order-last max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:px-1!"
      >
        {(["plano", "maqueta", "render"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={space === item}
            disabled={item !== "plano" && onSpace === null}
            title={
              item !== "plano" && onSpace === null ? "Primero hay que tener el plano" : undefined
            }
            onClick={() => onSpace?.(item)}
            className="disabled:opacity-60 lg:px-4"
          >
            {NAMES[item]}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-end gap-1.5 sm:flex-1">
        <ThemeButton />
        {quote ? (
          <Link
            href={quote}
            title="Lista de equipos y cotización"
            className="hover:bg-ink/6 flex min-h-12 items-center rounded-lg px-2.5 font-medium"
          >
            Cotizar
          </Link>
        ) : null}
        {children}
        {onPanel ? (
          <button
            type="button"
            aria-label="Mostrar el panel"
            title="Mostrar el panel"
            className="text-ink-soft hover:bg-ink/6 hover:text-ink flex size-12 items-center justify-center rounded-lg max-lg:hidden"
            onClick={onPanel}
          >
            <PanelIcon />
          </button>
        ) : null}
      </div>
    </header>
  );
}
