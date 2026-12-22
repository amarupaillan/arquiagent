import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark, Wordmark } from "./brand";

/**
 * La misma cabecera en todas las pantallas de la app: marca a la izquierda, acciones a la derecha,
 * 64 px de alto y fondo de lámina.
 */
export function AppBar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <header
      className={`bg-sheet border-line relative z-20 flex min-h-16 shrink-0 items-center gap-2 border-b px-3 sm:gap-3 sm:px-5 ${className}`}
    >
      {children}
    </header>
  );
}

/** Marca que lleva a Mis planos. `compact`: solo el símbolo, para dejar lugar en el iPad. */
export function HomeLink({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/planos"
      aria-label="ArquiAgent, inicio"
      className="hover:bg-paper flex min-h-12 shrink-0 items-center rounded-lg px-1.5"
    >
      {compact ? <BrandMark /> : <Wordmark textClassName="max-sm:hidden" />}
    </Link>
  );
}

export function SignOutButton() {
  return (
    <form action="/auth/salir" method="post">
      <button
        type="submit"
        className="text-ink-soft hover:bg-paper hover:text-ink flex min-h-12 items-center gap-2 rounded-lg px-3 text-base font-medium"
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
        </svg>
        Salir
      </button>
    </form>
  );
}
