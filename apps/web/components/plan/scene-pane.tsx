"use client";

import type { Op } from "@arquiagent/ops-schema";
import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import type { Product } from "../../lib/library/types";
import { cardSpot, type ScreenRect } from "./card-spot";
import type { Point } from "./geometry";
import type { Mover } from "./move/use-mover";
import type { Placing } from "./plan-canvas";

/** Lo que la mesa le puede pedir a la maqueta. */
export interface SceneHandle {
  /** Desde dónde se está mirando: de eso depende "a la derecha". null: todavía no abre. */
  view: () => View | null;
  /** El punto del piso que se ve en ese lugar de la ventana, en mm. null: ahí no hay piso. */
  pointAt: (clientX: number, clientY: number) => Point | null;
  /** Los productos de la librería que hay en el plano: de ahí sale cuáles son de marca. */
  products: () => readonly Product[];
  /** Muestra la maqueta entera, para que se vea lo que cambió. */
  reveal: () => void;
}

/** Lo que la mesa le pasa a la maqueta. */
export interface ScenePlace {
  planId: string;
  /** La maqueta para trabajar, o el render: el mismo modelo, como va a quedar. */
  mode: "maqueta" | "render";
  /** Versión guardada que se está viendo. null: todavía no hay ninguna. */
  revision: string | null;
  /** Pidieron una foto en la conversación. Quien la saca contesta, y no se repite al volver. */
  photoAsked: boolean;
  onPhotoAnswer: (answer: string) => void;
  onRender: () => void;
  /** Propone terminaciones que estaban guardadas solo en este equipo. false: ahora no se puede. */
  onBring?: ((ops: Op[]) => boolean) | undefined;
  /** Volver a la maqueta a corregir algo de lo que se iba a renderizar. null: el plano entero. */
  onFix: (id: string | null) => void;
  /** El plano guardado. */
  plan: Doc;
  /** El plano como quedaría, si hay una propuesta por aceptar. */
  proposal: Doc | null;
  /** Donde se quiere poner un equipo y no cabe: lo que ocuparía en el piso, mm. */
  misfit: readonly Point[] | null;
  selected: string | null;
  /** Capas de instalaciones apagadas, por su nombre en la maqueta. */
  hidden: readonly string[];
  /** Todo lo elegido, si rodeó varias. */
  marked: readonly string[];
  /** Con el lápiz puesto para marcar, el mouse rodea en vez de girar la vista. */
  drawing: boolean;
  /** Rodeó estas piezas. */
  onLasso: (ids: readonly string[]) => void;
  /** Para tomar las piezas con la mano. */
  mover: Mover;
  /** `seen`: dónde se ve la pieza dentro de la maqueta, en píxeles. Sin él, manda el dedo. */
  onPick: PickInScene;
  handle: RefObject<SceneHandle | null>;
  /** El interruptor de las instalaciones, para ponerlo con los demás botones. */
  layers: ReactNode;
}

export type PickInScene = (id: string | null, seen?: ScreenRect | null) => void;

/**
 * El lugar de la maqueta. La tarjeta aparece junto a la pieza donde estaba al tocarla, y ahí se queda
 * aunque se gire la vista: los botones no se escapan del dedo.
 */
export function ScenePane({
  onPick,
  children,
  floating,
}: {
  onPick: (id: string | null) => void;
  children: (onPick: PickInScene) => ReactNode;
  floating: (place: Placing) => ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  /** `finger`: el último toque, aunque haya sido para girar. `touched`: el que eligió una pieza. */
  const [spots, setSpots] = useState<{
    finger: Point | null;
    touched: Point | null;
    seen: ScreenRect | null;
  }>({ finger: null, touched: null, seen: null });
  const [frame, setFrame] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const node = pane.current;
    if (!node) return;
    const measure = (): void => setFrame({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={pane} className="absolute inset-0 overflow-hidden">
      <div
        className="absolute inset-0"
        onPointerUpCapture={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const finger = { x: event.clientX - box.left, y: event.clientY - box.top };
          setSpots((now) => ({ ...now, finger }));
        }}
      >
        {children((id, seen = null) => {
          setSpots((now) => ({ ...now, touched: now.finger, seen }));
          onPick(id);
        })}
      </div>
      {frame.width > 0
        ? floating({ frame, boxOf: () => cardSpot(spots.seen, spots.touched, frame) })
        : null}
    </div>
  );
}
