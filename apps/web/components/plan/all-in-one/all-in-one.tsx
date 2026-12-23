"use client";

import { type ReactNode, Suspense, useState } from "react";

/** En cuál de los dos dibujos está trabajando: de ahí salen el "acá" y el "a la derecha". */
export type Front = "plano" | "maqueta";

/**
 * Todo junto: el plano grande, y al lado la maqueta (o el último render) y el croquis. En el iPad
 * vertical van uno debajo del otro, y si no caben se recorren: el plano nunca se achica de más.
 */
export function AllInOne({
  plan,
  scene,
  render,
  sketch,
  onFront,
}: {
  plan: ReactNode;
  scene: ReactNode;
  /** Se arma recién cuando se pide verlo. */
  render: () => ReactNode;
  sketch: ReactNode;
  onFront: (front: Front) => void;
}) {
  const [last, setLast] = useState(false);
  return (
    <div className="grid min-h-0 flex-1 gap-2 overflow-y-auto p-2 max-lg:auto-rows-min max-lg:grid-rows-[minmax(17rem,5fr)_minmax(14rem,4fr)_minmax(12rem,3fr)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[minmax(0,3fr)_minmax(0,2fr)]">
      <section
        aria-label="Plano"
        className="drafting-grid ring-line relative min-h-0 min-w-0 overflow-hidden rounded-xl ring-1 lg:row-span-2"
        onPointerDownCapture={() => onFront("plano")}
      >
        {plan}
      </section>
      <section aria-label="Maqueta o render" className="flex min-h-0 min-w-0 flex-col gap-1">
        <div
          role="group"
          aria-label="Qué ver al lado del plano"
          className="seg shrink-0 self-start"
        >
          <button type="button" aria-pressed={!last} onClick={() => setLast(false)}>
            Maqueta
          </button>
          <button
            type="button"
            aria-pressed={last}
            onClick={() => {
              setLast(true);
              // La maqueta queda tapada: los botones de la pieza vuelven al plano.
              onFront("plano");
            }}
          >
            Último render
          </button>
        </div>
        <div className="glass relative min-h-0 flex-1 overflow-hidden rounded-xl">
          {/* La maqueta sigue armada detrás: levantarla de nuevo demora, y atiende lo que se diga. */}
          <div
            className={`absolute inset-0 ${last ? "invisible" : ""}`}
            onPointerDownCapture={() => onFront("maqueta")}
          >
            {scene}
          </div>
          {last ? (
            <div className="absolute inset-0">
              <Suspense>{render()}</Suspense>
            </div>
          ) : null}
        </div>
      </section>
      <section
        aria-label="Croquis"
        className="glass relative min-h-0 min-w-0 overflow-hidden rounded-xl"
      >
        <Suspense>{sketch}</Suspense>
      </section>
    </div>
  );
}
