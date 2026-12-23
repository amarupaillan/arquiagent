"use client";

import type { ReactNode } from "react";

import { CloseIcon } from "../icons";
import { type Hidden, IN_SCENE, type Layer, LAYERS } from "./layers";

/** Lo que se abre al lado de la barra. Va junto al dibujo, no encima; en el teléfono, sí lo tapa. */
export function LeftSection({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className="glass z-20 mt-2 ml-2 flex w-60 shrink-0 flex-col rounded-xl max-sm:absolute max-sm:inset-y-0 max-sm:left-[var(--rail,0px)] max-sm:bg-white/94!"
    >
      {/* Lo de adentro no le da alto a la mesa: la lista se recorre. */}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 flex flex-col gap-1 p-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="pl-1.5 font-semibold">{title}</h2>
            <button
              type="button"
              aria-label={`Cerrar ${title.toLowerCase()}`}
              onClick={onClose}
              className="text-ink-soft hover:bg-ink/6 hover:text-ink flex size-12 items-center justify-center rounded-lg"
            >
              <CloseIcon />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </div>
      </div>
    </aside>
  );
}

/** Qué se ve en el dibujo. */
export function LayerList({
  hidden,
  scene,
  onToggle,
  onAll,
}: {
  hidden: Hidden;
  /** Solo se ve la maqueta: no escribe medidas ni nombres. */
  scene: boolean;
  onToggle: (layer: Layer) => void;
  onAll: () => void;
}) {
  return (
    <>
      <ul>
        {LAYERS.filter((layer) => !scene || IN_SCENE.has(layer.id)).map((layer) => {
          const on = !hidden.has(layer.id);
          return (
            <li key={layer.id}>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => onToggle(layer.id)}
                className="hover:bg-ink/5 flex min-h-12 w-full items-center gap-2 rounded-lg px-1.5 text-left font-medium"
              >
                <span className={`min-w-0 flex-1 ${on ? "" : "text-ink-soft"}`}>{layer.name}</span>
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 ${
                    on ? "bg-ink justify-end" : "bg-ink/25 justify-start"
                  }`}
                >
                  <span className="size-4 rounded-full bg-white" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {hidden.size > 0 ? (
        <button
          type="button"
          onClick={onAll}
          className="border-ink/12 hover:bg-white mt-1 min-h-12 w-full rounded-lg border bg-white/80 font-medium"
        >
          Mostrar todo
        </button>
      ) : null}
      <p className="text-ink-soft px-1.5 pt-2 text-sm leading-snug">
        Esconder es solo para mirar. El PDF, el DXF y el render salen completos, y lo elegido o
        propuesto se ve siempre.
      </p>
    </>
  );
}
