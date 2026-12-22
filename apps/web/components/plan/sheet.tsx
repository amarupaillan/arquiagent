"use client";

import type { Drawing } from "@arquiagent/plan-core";
import Image from "next/image";
import { type ReactNode, useState } from "react";

import { Button } from "../ui/button";
import { type Ghosts, PlanView } from "./plan-view";
import { useZoom, type Zoom, ZoomControls, ZoomPane } from "./zoom-pane";

type View = "plano" | "foto" | "ambos";

/** Alto mínimo de letra en la pantalla, px. */
const MIN_TEXT_PX = 14;

interface SheetProps {
  name: string;
  drawing: Drawing | null;
  changed: readonly string[];
  ghosts: Ghosts | null;
  pending: boolean;
  photo: string | null;
  working: boolean;
  canDraw: boolean;
  deciding: boolean;
  onAccept: () => void;
  onUndo: () => void;
}

/**
 * La lámina: el plano, la foto del croquis o los dos lado a lado. Arriba, una barra con qué ver y el
 * zoom, fuera del dibujo para que nunca tape una cota. Abajo, la propuesta por decidir.
 */
export function Sheet(props: SheetProps) {
  const { drawing, photo, pending } = props;
  const [picked, setPicked] = useState<View | null>(null);
  const planZoom = useZoom();
  const photoZoom = useZoom();
  // Mientras no hay plano se ve la foto; después, los dos, para poder comparar.
  const fallback: View = drawing === null ? "foto" : photo === null ? "plano" : "ambos";
  const view: View = picked === null || drawing === null || photo === null ? fallback : picked;
  const showPhoto = photo !== null && view !== "plano";
  const showPlan = drawing !== null && view !== "foto";

  return (
    <section aria-label="Plano" className="flex min-h-0 min-w-0 flex-1 flex-col p-3 lg:p-4">
      <div className="bg-sheet border-line shadow-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
        {props.working ? (
          <div className="absolute inset-x-0 top-0 z-10 h-1 overflow-hidden">
            <div className="bg-pencil pencil-run h-full w-1/3" />
          </div>
        ) : null}
        {drawing || photo ? (
          <div className="border-line flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1">
            {drawing && photo ? (
              <div
                className="bg-paper-deep flex rounded-lg p-0.5"
                role="group"
                aria-label="Qué ver"
              >
                <ViewButton current={view} value="plano" onPick={setPicked}>
                  Plano
                </ViewButton>
                <ViewButton current={view} value="foto" onPick={setPicked}>
                  Croquis
                </ViewButton>
                <ViewButton current={view} value="ambos" onPick={setPicked}>
                  Los dos
                </ViewButton>
              </div>
            ) : (
              <p className="text-ink-soft px-2 font-medium">
                {drawing ? "Plano" : "Croquis que mandó"}
              </p>
            )}
            <div className="ml-auto flex items-center gap-2">
              {showPhoto && showPlan ? (
                <span className="text-ink-soft hidden text-sm md:inline">Croquis</span>
              ) : null}
              {showPhoto ? <ZoomControls label="Croquis" zoom={photoZoom} /> : null}
              {showPhoto && showPlan ? (
                <span className="text-ink-soft hidden pl-2 text-sm md:inline">Plano</span>
              ) : null}
              {showPlan ? <ZoomControls label="Plano" zoom={planZoom} /> : null}
            </div>
          </div>
        ) : null}
        <div
          className={`grid min-h-0 flex-1 ${
            view === "ambos" ? "grid-cols-[2fr_3fr] portrait:max-lg:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {showPhoto ? (
            <div className={`bg-paper min-h-0 ${view === "ambos" ? "border-line border-r" : ""}`}>
              <ZoomPane label="Croquis" attach={photoZoom.frame} zoom={photoZoom.zoom}>
                <Image
                  src={photo}
                  alt="Foto del croquis"
                  unoptimized
                  fill
                  sizes="100vw"
                  className="object-contain p-3"
                />
              </ZoomPane>
            </div>
          ) : null}
          {showPlan ? (
            <div className="drafting-grid min-h-0">
              <ZoomPane label="Plano" attach={planZoom.frame} zoom={planZoom.zoom}>
                <PlanView
                  drawing={drawing}
                  changed={props.changed}
                  ghosts={props.ghosts}
                  label={`Plano ${props.name}`}
                  minTextMm={minTextMm(drawing, planZoom)}
                  className="absolute inset-0 h-full w-full p-3"
                />
              </ZoomPane>
            </div>
          ) : null}
          {!drawing && !photo ? (
            <div className="drafting-grid flex min-h-0 items-center justify-center p-6">
              <p className="text-ink-soft max-w-sm text-center text-lg">
                Aquí va a aparecer el plano.
              </p>
            </div>
          ) : null}
        </div>
        {pending && props.canDraw ? (
          <div className="bg-pencil-soft border-line flex shrink-0 flex-wrap items-center gap-3 border-t px-4 py-3">
            <p className="min-w-48 flex-1">
              <span className="text-pencil font-semibold">Lo azul es mi propuesta.</span>{" "}
              {props.ghosts ? "Lo rojo se borra. " : ""}
              Si falta algo, dígamelo y lo corrijo.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={props.deciding}
                onClick={props.onUndo}
              >
                Deshacer
              </Button>
              <Button type="button" disabled={props.deciding} onClick={props.onAccept}>
                Está bien
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Cuántos mm del plano tiene que medir la letra para verse de 13 px con el zoom de ahora. */
function minTextMm(drawing: Drawing, zoom: Zoom): number {
  const { width, height } = zoom.size;
  if (width === 0 || height === 0) return 0;
  const b = drawing.bounds;
  // Con el margen interior del marco (p-3) y algo de holgura para lo que sale afuera.
  const scale =
    zoom.zoom * Math.min((width - 24) / (b.max_x - b.min_x), (height - 24) / (b.max_y - b.min_y));
  return scale > 0 ? (MIN_TEXT_PX * 1.08) / scale : 0;
}

function ViewButton({
  current,
  value,
  onPick,
  children,
}: {
  current: View;
  value: View;
  onPick: (view: View) => void;
  children: ReactNode;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onPick(value)}
      className={`min-h-12 rounded-md px-4 text-base font-medium transition-colors sm:px-5 ${
        active ? "bg-sheet text-ink shadow-card" : "text-ink-soft hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
