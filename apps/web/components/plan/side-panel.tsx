"use client";

import type { ReactNode } from "react";

import { ChevronIcon, CloseIcon } from "./icons";

export type Tab = "conversacion" | "historial" | "revision";
/** `auto`: abierta al lado del plano si hay ancho; en el iPad vertical, recogida abajo. */
export type PanelState = "auto" | "open" | "closed";

const NAMES: Record<Tab, string> = {
  conversacion: "Conversación",
  historial: "Historial",
  revision: "Revisión",
};

/**
 * Conversación e historial. Al lado del plano en pantallas anchas; en el iPad vertical, una hoja que
 * sube desde abajo, ocupa menos de la mitad y achica el plano en vez de taparlo.
 */
export function SidePanel({
  tab,
  state,
  reviewing,
  onTab,
  onState,
  children,
}: {
  tab: Tab;
  state: PanelState;
  /** Hay una revisión hecha: se agrega su pestaña. */
  reviewing: boolean;
  onTab: (tab: Tab) => void;
  onState: (state: PanelState) => void;
  children: ReactNode;
}) {
  const tabs: Tab[] = reviewing
    ? ["conversacion", "historial", "revision"]
    : ["conversacion", "historial"];
  const body = state === "open" ? "flex" : state === "closed" ? "hidden" : "hidden lg:flex";
  return (
    <section
      aria-label={NAMES[tab]}
      className={`bg-sheet border-line flex min-h-0 min-w-0 shrink-0 flex-col border-t lg:w-96 lg:border-t-0 lg:border-l ${
        state === "open" ? "max-lg:h-[46%]" : ""
      } ${state === "closed" ? "lg:hidden" : ""}`}
    >
      <div className="border-line flex h-14 shrink-0 items-stretch gap-1 border-b px-2">
        <div role="tablist" aria-label="Panel" className="flex min-w-0 flex-1 items-stretch">
          {tabs.map((item) => {
            const active = item === tab;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                id={`tab-${item}`}
                aria-selected={active}
                aria-controls="panel-plano"
                tabIndex={active ? 0 : -1}
                onKeyDown={(event) => {
                  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
                  if (!step) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const next = tabs[(tabs.indexOf(item) + step + tabs.length) % tabs.length] as Tab;
                  onTab(next);
                  document.getElementById(`tab-${next}`)?.focus();
                }}
                onClick={() => {
                  onTab(item);
                  if (state !== "open") onState("open");
                }}
                className={`relative px-3 text-lg font-medium whitespace-nowrap ${
                  active
                    ? "text-ink after:bg-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.75 after:rounded-full"
                    : "text-ink-soft hover:text-ink"
                }`}
              >
                {NAMES[item]}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onState(state === "open" ? "closed" : "open")}
          aria-label={state === "open" ? "Recoger el panel" : "Subir el panel"}
          className="text-ink-soft hover:bg-paper-deep hover:text-ink my-1 flex size-12 shrink-0 items-center justify-center rounded-lg lg:hidden"
        >
          <ChevronIcon up={state !== "open"} />
        </button>
        <button
          type="button"
          onClick={() => onState("closed")}
          aria-label="Esconder el panel"
          className="text-ink-soft hover:bg-paper-deep hover:text-ink my-1 hidden size-12 shrink-0 items-center justify-center rounded-lg lg:flex"
        >
          <CloseIcon />
        </button>
      </div>
      <div
        id="panel-plano"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className={`min-h-0 flex-1 flex-col ${body}`}
      >
        {children}
      </div>
    </section>
  );
}
