"use client";

import type { ServiceKind } from "@arquiagent/ops-schema";
import { SERVICES } from "@arquiagent/plan-core";
import { useEffect, useRef } from "react";

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Mostrar y esconder cada instalación. Solo cambia lo que se ve: no se guarda ni toca el plano, así
 * que también sirve para quien solo puede mirar.
 */
export function LayerToggle({
  layers,
  hidden,
  onChange,
}: {
  layers: readonly ServiceKind[];
  hidden: ReadonlySet<ServiceKind>;
  onChange: (hidden: ReadonlySet<ServiceKind>) => void;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent): void => {
      const menu = root.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  if (layers.length === 0) return null;
  const off = layers.filter((kind) => hidden.has(kind)).length;
  return (
    <details
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !root.current?.open) return;
        event.preventDefault();
        event.stopPropagation();
        root.current.open = false;
        root.current.querySelector("summary")?.focus();
      }}
    >
      <summary className="glass hover:bg-paper-deep flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-lg px-3 font-medium [&::-webkit-details-marker]:hidden">
        Instalaciones
        <span className="text-ink-soft text-sm">
          {off === 0 ? layers.length : `${layers.length - off} de ${layers.length}`}
        </span>
      </summary>
      <div
        role="group"
        aria-label="Instalaciones que se ven"
        className="bg-sheet shadow-card border-line absolute top-full left-0 z-30 mt-1 w-60 rounded-xl border p-1.5"
      >
        {layers.map((kind) => {
          const { name, code, color } = SERVICES[kind];
          return (
            <label
              key={kind}
              className="hover:bg-paper-deep flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2 font-medium"
            >
              <input
                type="checkbox"
                className="size-5"
                checked={!hidden.has(kind)}
                onChange={(event) => {
                  const next = new Set(hidden);
                  if (event.target.checked) next.delete(kind);
                  else next.add(kind);
                  onChange(next);
                }}
              />
              <span
                aria-hidden="true"
                className="bg-sheet flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold"
                style={{ borderColor: color, color }}
              >
                {code}
              </span>
              {capital(name)}
            </label>
          );
        })}
      </div>
    </details>
  );
}
