"use client";

import type { Drawing } from "@arquiagent/plan-core";
import Image from "next/image";
import { type ReactNode, useState } from "react";

import { Button } from "../ui/button";
import { type Ghosts, PlanView, squareMetres } from "./plan-view";
import { ZoomPane } from "./zoom-pane";

type View = "plano" | "foto" | "ambos";

interface SheetProps {
  name: string;
  version: number;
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

/** La lámina: el plano, la foto del croquis o los dos lado a lado, con su viñeta abajo. */
export function Sheet(props: SheetProps) {
  const { drawing, photo, pending } = props;
  const [picked, setPicked] = useState<View | null>(null);
  // Mientras no hay plano se ve la foto; después, los dos, para poder comparar.
  const fallback: View = drawing === null ? "foto" : photo === null ? "plano" : "ambos";
  const view: View = picked === null || drawing === null || photo === null ? fallback : picked;
  const area = drawing?.rooms.reduce((sum, room) => sum + room.area_m2, 0) ?? 0;

  return (
    <section aria-label="Plano" className="flex min-h-0 min-w-0 flex-col p-3 lg:p-4">
      <div className="border-ink bg-sheet relative flex min-h-0 flex-1 flex-col border">
        {props.working ? (
          <div className="absolute inset-x-0 top-0 z-10 h-1 overflow-hidden">
            <div className="bg-pencil pencil-run h-full w-1/3" />
          </div>
        ) : null}
        {drawing && photo ? (
          <div className="border-line flex border-b" role="group" aria-label="Qué ver">
            <ViewButton current={view} value="ambos" onPick={setPicked}>
              Los dos
            </ViewButton>
            <ViewButton current={view} value="plano" onPick={setPicked}>
              Plano
            </ViewButton>
            <ViewButton current={view} value="foto" onPick={setPicked}>
              Croquis
            </ViewButton>
          </div>
        ) : null}
        <div
          className={`grid min-h-0 flex-1 ${
            view === "ambos" ? "grid-cols-[2fr_3fr] portrait:max-lg:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {photo && view !== "plano" ? (
            <div className={`bg-muted min-h-0 ${view === "ambos" ? "border-line border-r" : ""}`}>
              <ZoomPane label="Croquis">
                <Image
                  src={photo}
                  alt="Foto del croquis"
                  unoptimized
                  fill
                  sizes="100vw"
                  className="object-contain p-2"
                />
              </ZoomPane>
            </div>
          ) : null}
          {drawing && view !== "foto" ? (
            <ZoomPane label="Plano">
              <PlanView
                drawing={drawing}
                changed={props.changed}
                ghosts={props.ghosts}
                label={`Plano ${props.name}`}
                className="absolute inset-0 h-full w-full"
              />
            </ZoomPane>
          ) : null}
          {!drawing && !photo ? (
            <p className="text-ink-soft m-auto max-w-sm p-6 text-center">
              Aquí va a aparecer el plano.
            </p>
          ) : null}
        </div>
        {pending && props.canDraw ? (
          <div className="bg-pencil-soft border-line flex flex-wrap items-center gap-3 border-t p-3">
            <p className="min-w-48 flex-1">
              <span className="text-pencil font-semibold">Lo azul es mi propuesta.</span>{" "}
              {props.ghosts ? "Lo rojo se borra. " : ""}
              Si falta algo, dígamelo y lo corrijo.
            </p>
            <Button
              type="button"
              size="touch"
              variant="outline"
              disabled={props.deciding}
              onClick={props.onUndo}
            >
              Deshacer
            </Button>
            <Button type="button" size="touch" disabled={props.deciding} onClick={props.onAccept}>
              Está bien
            </Button>
          </div>
        ) : null}
        <dl className="border-ink divide-ink text-base flex divide-x border-t">
          <Cell title="Plano" grow>
            {props.name}
          </Cell>
          <Cell title="Versión">{props.version}</Cell>
          {area > 0 ? <Cell title="Superficie">{squareMetres(area)}</Cell> : null}
          <Cell title="Estado">{pending ? "Propuesta" : "Borrador"}</Cell>
        </dl>
      </div>
    </section>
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
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onPick(value)}
      className={`min-h-12 px-5 font-medium ${active ? "bg-ink text-white" : "hover:bg-accent"}`}
    >
      {children}
    </button>
  );
}

function Cell({
  title,
  grow = false,
  children,
}: {
  title: string;
  grow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`px-3 py-1.5 ${grow ? "min-w-0 flex-1" : "shrink-0"}`}>
      <dt className="text-ink-soft text-sm leading-tight">{title}</dt>
      <dd className="font-plan truncate text-lg leading-tight">{children}</dd>
    </div>
  );
}
