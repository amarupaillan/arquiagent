"use client";

import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import type { Finish, SceneOp } from "@arquiagent/scene-core";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { cardSpot, type ScreenRect } from "./card-spot";
import type { Point } from "./geometry";
import type { Hidden } from "./left-bar/layers";
import type { Mover } from "./move/use-mover";
import type { Placing } from "./plan-canvas";

export interface SceneContext {
  finishes: Record<string, Finish>;
  space: string | null;
  /** La última terminación que puso, si sigue ahí. */
  last: { said: string; piece: string | null } | null;
}

/** Lo que la mesa le puede pedir a la maqueta. */
export interface SceneHandle {
  /** Desde dónde se está mirando: de eso depende "a la derecha". null: todavía no abre. */
  view: () => View | null;
  /**
   * Lo que contesta, si la frase era de la maqueta (una terminación) y ya se atendió: no cambia el
   * plano. null: no era de ella.
   */
  say: (said: string) => string | null;
  /** Pone terminaciones que ya vienen decididas, todas o ninguna. Lo que contesta queda a la vista. */
  put: (ops: readonly SceneOp[], said: string) => { ok: boolean; said: string };
  /** "Sí", "ok": elige la única opción que ofreció. null: no estaba ofreciendo nada. */
  yes: (sure: boolean) => string | null;
  /** Lo que hace falta para buscar cómo resolver una frase. */
  context: () => SceneContext;
  /** Vuelve a mostrar la maqueta entera. */
  home: () => void;
  /** true: lo último fue una terminación y ya la sacó. false: lo que hay que deshacer es del plano. */
  undo: () => boolean;
  /** El punto del piso que se ve en ese lugar de la ventana, en mm. null: ahí no hay piso. */
  pointAt: (clientX: number, clientY: number) => Point | null;
}

/** Lo que la mesa le pasa a la maqueta. */
/** Terminaciones ya elegidas, que esperan a que se abra la maqueta. */
export interface ChosenFinish {
  ops: readonly SceneOp[];
  said: string;
}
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
  /** Lo dijo en el plano y era de la maqueta: se atiende al abrirla. */
  toSay: string | ChosenFinish | null;
  /** null: tampoco era de la maqueta. */
  onSaid: (answer: string | null) => void;
  /** El plano guardado. */
  plan: Doc;
  /** El plano como quedaría, si hay una propuesta por aceptar. */
  proposal: Doc | null;
  /** Donde se quiere poner un equipo y no cabe: lo que ocuparía en el piso, mm. */
  misfit: readonly Point[] | null;
  selected: string | null;
  /** Capas que no quiere ver. La maqueta las respeta; el render sale completo. */
  hidden: Hidden;
  /** Para tomar las piezas con la mano. */
  mover: Mover;
  /** `seen`: dónde se ve la pieza dentro de la maqueta, en píxeles. Sin él, manda el dedo. */
  onPick: PickInScene;
  handle: RefObject<SceneHandle | null>;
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
