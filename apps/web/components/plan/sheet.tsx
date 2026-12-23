"use client";

import Image from "next/image";
import { type ReactNode, useState } from "react";

import { Button } from "../ui/button";
import { EyeIcon, ReviewIcon } from "./icons";
import { useZoom, type Zoom, ZoomControls, ZoomPane } from "./zoom-pane";

type View = "plano" | "foto" | "ambos";

interface SheetProps {
  /** false: todavía no hay nada dibujado. */
  drawn: boolean;
  photo: string | null;
  /** Recién leído: conviene ver el croquis al lado para comparar. */
  compare: boolean;
  working: boolean;
  /** null: no hay un antes que mostrar. */
  before: { showing: boolean; show: (on: boolean) => void } | null;
  onReview: (() => void) | null;
  /** Cuántas cosas marcó la revisión en el plano. */
  found?: number;
  /** Hay un aviso elegido: el plano tiene que estar a la vista. */
  pointing?: boolean;
  /** Lo del lápiz: va en la barra, fuera del dibujo. */
  tools?: ReactNode;
  /** Avisos sobre el plano: qué versión se está mirando, qué hay que tocar. */
  banner: ReactNode;
  /** Lo que hay por decidir o contestar, debajo del plano. */
  footer: ReactNode;
  /** La maqueta, en el lugar del plano y del croquis. */
  scene?: ReactNode;
  /** Todo junto: dónde va el plano, dónde la maqueta, y qué más se ve. */
  together?: ((plan: ReactNode, scene: ReactNode) => ReactNode) | undefined;
  children: (zoom: Zoom) => ReactNode;
}

/**
 * La lámina: el plano, la foto del croquis o los dos lado a lado. Arriba, una barra con qué ver y el
 * zoom, fuera del dibujo para que nunca tape una cota.
 */
export function Sheet(props: SheetProps) {
  const { drawn, before, together } = props;
  // Con todo junto, el croquis ya tiene su lugar.
  const photo = together ? null : props.photo;
  const [picked, setPicked] = useState<View | null>(null);
  const planZoom = useZoom();
  const photoZoom = useZoom();
  // Mientras no hay plano se ve la foto. Recién leído, los dos; después manda el plano.
  const fallback: View = !drawn
    ? "foto"
    : photo === null
      ? "plano"
      : props.compare
        ? "ambos"
        : "plano";
  const asked: View = picked === null || !drawn || photo === null ? fallback : picked;
  const view: View = asked === "foto" && drawn && props.pointing ? "plano" : asked;
  const showPhoto = photo !== null && view !== "plano";
  const showPlan = drawn && view !== "foto";
  const plan = (
    <>
      {props.children(planZoom)}
      {before?.showing ? (
        <p className="bg-ink pointer-events-none absolute top-3 left-3 rounded-lg px-3 py-1.5 font-medium text-white">
          Antes
        </p>
      ) : null}
    </>
  );

  return (
    <section
      aria-label="Plano"
      // Con la letra muy grande la página baja; el dibujo no se achica hasta desaparecer.
      className="flex min-h-0 min-w-0 flex-1 flex-col max-lg:min-h-[max(15rem,30rem-240px)] in-[:has(:is(textarea,input):focus)]:min-h-0"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        {props.working ? (
          <div className="absolute inset-x-0 top-0 z-30 h-1 overflow-hidden">
            <div className="bg-pencil pencil-run h-full w-1/3" />
          </div>
        ) : null}
        {(together || !props.scene) && (drawn || photo) ? (
          <div className="flex min-h-13 shrink-0 flex-wrap items-center gap-x-0.5 px-2 pt-1.5">
            {drawn && photo ? (
              <div className="seg mr-1 shrink-0" role="group" aria-label="Qué ver">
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
            ) : null}
            {!drawn ? <p className="text-ink-soft px-2 font-medium">Croquis que mandó</p> : null}
            {showPlan && props.onReview ? (
              <Button type="button" variant="ghost" className="px-3" onClick={props.onReview}>
                <ReviewIcon />
                Revíselo
                {props.found ? (
                  <span
                    aria-label={props.found === 1 ? "1 aviso" : `${props.found} avisos`}
                    className="bg-doubt flex h-5.5 min-w-5.5 items-center justify-center rounded-full px-1.5 text-sm font-semibold text-white tabular-nums"
                  >
                    {props.found}
                  </span>
                ) : null}
              </Button>
            ) : null}
            {showPlan && before ? <BeforeButton {...before} /> : null}
            {showPlan ? props.tools : null}
            {showPlan ? (
              <div className="ml-auto">
                <ZoomControls label="Plano" zoom={planZoom} />
              </div>
            ) : null}
          </div>
        ) : null}
        {props.banner}
        {together && drawn ? (
          together(plan, props.scene)
        ) : props.scene ? (
          <div className="relative mx-2 mt-2 min-h-0 flex-1 overflow-hidden rounded-xl">
            {props.scene}
          </div>
        ) : (
          <div
            className={`grid min-h-0 flex-1 grid-rows-1 ${
              view === "ambos" && showPhoto && showPlan
                ? "grid-cols-[2fr_3fr] portrait:max-lg:grid-cols-2"
                : "grid-cols-1"
            }`}
          >
            {showPhoto ? (
              <div className={"glass relative m-2 min-h-0 overflow-hidden rounded-xl"}>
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
                <div className="absolute right-2 bottom-2">
                  <ZoomControls label="Croquis" zoom={photoZoom} />
                </div>
              </div>
            ) : null}
            {showPlan ? <div className="drafting-grid relative min-h-0 min-w-0">{plan}</div> : null}
            {!drawn && !photo ? (
              <div className="drafting-grid flex min-h-0 items-center justify-center p-6">
                <p className="text-ink-soft max-w-sm text-center text-lg">
                  Aquí va a aparecer el plano.
                </p>
              </div>
            ) : null}
          </div>
        )}
        {props.footer}
      </div>
    </section>
  );
}

/** Un toque más corto que esto deja puesto el "antes"; uno más largo lo suelta al levantar. */
const HOLD_MS = 350;

/** Antes / Ahora: mantener apretado para mirar. Un toque corto, o el teclado, lo deja puesto. */
function BeforeButton({ showing, show }: { showing: boolean; show: (on: boolean) => void }) {
  const [press, setPress] = useState<{ at: number; was: boolean } | null>(null);
  const release = (at: number): void => {
    if (!press) return;
    show(at - press.at < HOLD_MS ? !press.was : false);
    setPress(null);
  };
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={showing}
      title="Manténgalo apretado para ver cómo estaba antes"
      className={`touch-none px-3 select-none ${showing ? "bg-ink text-white hover:bg-ink hover:text-white" : ""}`}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setPress({ at: event.timeStamp, was: showing });
        show(true);
      }}
      onPointerUp={(event) => release(event.timeStamp)}
      onPointerCancel={() => {
        setPress(null);
        show(false);
      }}
      // El teclado y los lectores de pantalla llegan sin puntero (`detail` 0).
      onClick={(event) => {
        if (event.detail === 0) show(!showing);
      }}
    >
      <EyeIcon />
      {showing ? "Ver ahora" : "Ver antes"}
    </Button>
  );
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
    <button type="button" aria-pressed={active} onClick={() => onPick(value)}>
      {children}
    </button>
  );
}
