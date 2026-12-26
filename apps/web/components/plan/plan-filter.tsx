"use client";

import { type ReactNode, useDeferredValue, useId, useState } from "react";

export interface FilterItem {
  id: string;
  /** Texto donde se busca: nombre, recintos y lo último que se dijo. */
  text: string;
  card: ReactNode;
  /** Está dentro de un proyecto: solo aparece al buscar. */
  inside?: boolean;
}

/** Normaliza para buscar sin importar tildes ni mayúsculas: "cocína" encuentra "Cocina". */
const plain = (value: string): string =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Busca dentro de la lista que ya está cargada. No pide nada al servidor. */
export function PlanFilter({ items }: { items: FilterItem[] }) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const fieldId = useId();
  const words = plain(deferred).split(/\s+/).filter(Boolean);
  const listed = items.filter((item) => !item.inside);
  const shown =
    words.length === 0
      ? listed
      : items.filter((item) => {
          const text = plain(item.text);
          return words.every((word) => text.includes(word));
        });

  return (
    <div className="space-y-4">
      {items.length > 6 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label htmlFor={fieldId} className="sr-only">
            Buscar un plano
          </label>
          <div className="relative w-full max-w-md">
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="text-ink-soft pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4.5 4.5" />
            </svg>
            <input
              id={fieldId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre, recinto o lo que escribió"
              autoComplete="off"
              enterKeyHint="search"
              className="border-input bg-sheet text-ink placeholder:text-ink-soft/80 focus-visible:outline-ring min-h-11 w-full rounded-lg border pr-3 pl-11 text-base shadow-xs focus-visible:outline-3 focus-visible:outline-offset-1"
            />
          </div>
          <p className="text-ink-soft" aria-live="polite">
            {words.length === 0
              ? `${listed.length} planos`
              : `${shown.length} de ${items.length} planos`}
          </p>
        </div>
      ) : null}
      {listed.length === 0 && words.length === 0 ? (
        <p className="text-ink-soft">Todos sus planos están en un proyecto.</p>
      ) : shown.length === 0 ? (
        <div className="border-line-strong flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
          <p className="text-base">Ningún plano tiene «{deferred.trim()}».</p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="border-input bg-sheet hover:bg-paper-deep min-h-11 rounded-lg border px-4 font-medium"
          >
            Ver todos los planos
          </button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 xl:grid-cols-4 lg:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id}>{item.card}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
