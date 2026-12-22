"use client";

import type { ReactNode } from "react";

import { ChevronIcon, CloseIcon } from "./icons";

export type Tab = "propiedades" | "conversacion" | "historial" | "revision";
/** `auto`: abierto, salvo en el teléfono, donde parte recogido. */
export type PanelState = "auto" | "open" | "closed";

const NAMES: Record<Tab, string> = {
  propiedades: "Propiedades",
  conversacion: "Asistente",
  historial: "Historial",
  revision: "Revisión",
};

/**
 * Lo elegido, la conversación y el historial. Una tarjeta al lado del dibujo en pantallas anchas; en el
 * iPad vertical, acoplada abajo. Recogida deja a mano la caja para escribir.
 */
export function SidePanel({
  tab,
  state,
  reviewing,
  asking,
  onTab,
  onState,
  children,
}: {
  tab: Tab;
  state: PanelState;
  /** Hay una revisión hecha: se agrega su pestaña. */
  reviewing: boolean;
  /** La IA espera una respuesta en la conversación. */
  asking: boolean;
  onTab: (tab: Tab) => void;
  onState: (state: PanelState) => void;
  children: ReactNode;
}) {
  const tabs: Tab[] = [
    "propiedades",
    "conversacion",
    "historial",
    ...(reviewing ? (["revision"] as const) : []),
  ];
  const fold = (open: boolean, className: string) => (
    <button
      type="button"
      onClick={() => onState(open ? "closed" : "open")}
      aria-label={open ? "Recoger el panel" : "Subir el panel"}
      className={`text-ink-soft hover:bg-ink/6 hover:text-ink flex size-12 shrink-0 items-center justify-center rounded-lg ${className}`}
    >
      <ChevronIcon up={!open} />
    </button>
  );
  return (
    <section
      aria-label={NAMES[tab]}
      data-state={state}
      className={`desk-panel glass relative z-10 m-2 mt-0 flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden rounded-xl lg:mt-2 lg:ml-0 lg:w-[20.5rem] ${
        state === "closed"
          ? "lg:hidden"
          : state === "open"
            ? "max-lg:h-[clamp(14rem,46%,21rem)]"
            : "sm:max-lg:h-[clamp(14rem,46%,21rem)]"
      }`}
    >
      <div className="flex shrink-0 items-center gap-1 p-1.5 pb-1">
        <div
          role="tablist"
          aria-label="Panel"
          className="seg min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]"
        >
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
                className={`relative flex-auto ${reviewing ? "px-1! text-sm!" : "px-2!"}`}
              >
                {NAMES[item]}
                {item === "conversacion" && asking && !active ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="bg-doubt absolute top-1.5 right-1 size-2 rounded-full"
                    />
                    <span className="sr-only">, tiene una pregunta</span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        {state === "auto" ? (
          <>
            {fold(false, "sm:hidden")}
            {fold(true, "max-sm:hidden lg:hidden")}
          </>
        ) : (
          fold(state === "open", "lg:hidden")
        )}
        <button
          type="button"
          onClick={() => onState("closed")}
          aria-label="Esconder el panel"
          className="text-ink-soft hover:bg-ink/6 hover:text-ink flex w-12 min-h-12 shrink-0 items-center justify-center rounded-lg max-lg:hidden"
        >
          <CloseIcon />
        </button>
      </div>
      <div
        id="panel-plano"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {children}
      </div>
    </section>
  );
}
