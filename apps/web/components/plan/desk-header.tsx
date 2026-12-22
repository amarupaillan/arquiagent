import Link from "next/link";
import type { ReactNode } from "react";

import { AppBar, HomeLink } from "../app-bar";
import { Button } from "../ui/button";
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
  children,
}: {
  name: string;
  meta: readonly string[];
  space: Space;
  /** null: este plano todavía no tiene maqueta. */
  onSpace: ((space: Space) => void) | null;
  /** El panel del lado está escondido: botón para traerlo de vuelta. */
  onPanel: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <AppBar className="flex-wrap gap-1 sm:gap-2">
      <HomeLink compact />
      <Button asChild variant="ghost" className="px-2.5 sm:px-3">
        <Link href="/planos" aria-label="Mis planos">
          <BackIcon />
          <span className="max-sm:hidden">Mis planos</span>
        </Link>
      </Button>
      <div className="border-line ml-1 min-w-24 flex-1 border-l pl-3">
        <h1 className="truncate text-lg leading-tight font-semibold">{name}</h1>
        <p className="text-ink-soft truncate text-base leading-tight">{meta.join(" · ")}</p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <div
          role="group"
          aria-label="Plano, maqueta o render"
          className="bg-paper-deep flex rounded-lg p-0.5 max-sm:hidden"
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
              className={`min-h-12 rounded-md px-3 text-base font-medium disabled:opacity-60 lg:px-4 ${
                space === item ? "bg-sheet text-ink shadow-card" : "text-ink-soft"
              }`}
            >
              {NAMES[item]}
            </button>
          ))}
        </div>
        {children}
        {onPanel ? (
          <Button type="button" variant="ghost" className="px-3 max-lg:hidden" onClick={onPanel}>
            <PanelIcon />
            Conversación
          </Button>
        ) : null}
      </div>
    </AppBar>
  );
}
