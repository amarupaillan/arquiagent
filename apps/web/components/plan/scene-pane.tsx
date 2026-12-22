"use client";

import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import type { Point } from "./geometry";
import type { Placing } from "./plan-canvas";

/** Lo que la mesa le puede pedir a la maqueta. */
export interface SceneHandle {
  /** Desde dónde se está mirando: de eso depende "a la derecha". null: todavía no abre. */
  view: () => View | null;
  /** true: la frase era de la maqueta (una terminación) y ya se atendió. No cambia el plano. */
  say: (said: string) => boolean;
  /** true: lo último fue una terminación y ya la sacó. false: lo que hay que deshacer es del plano. */
  undo: () => boolean;
}

/** Lo que la mesa le pasa a la maqueta. */
export interface ScenePlace {
  planId: string;
  /** El plano guardado. */
  plan: Doc;
  /** El plano como quedaría, si hay una propuesta por aceptar. */
  proposal: Doc | null;
  selected: string | null;
  onPick: (id: string | null) => void;
  handle: RefObject<SceneHandle | null>;
}

/** Medio dedo, en píxeles: lo que la tarjeta no debe tapar. */
const FINGER_PX = 28;

/**
 * El lugar de la maqueta. En 3D una pieza no tiene un rectángulo fijo en la pantalla, así que la
 * tarjeta aparece junto a donde se tocó.
 */
export function ScenePane({
  onPick,
  children,
  floating,
}: {
  onPick: (id: string | null) => void;
  children: (onPick: (id: string | null) => void) => ReactNode;
  floating: (place: Placing) => ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  /** `finger`: el último toque, aunque haya sido para girar. `touched`: el que eligió una pieza. */
  const [spots, setSpots] = useState<{ finger: Point | null; touched: Point | null }>({
    finger: null,
    touched: null,
  });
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

  const at = spots.touched ?? { x: frame.width / 2, y: frame.height / 2 };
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
        {children((id) => {
          setSpots((now) => ({ ...now, touched: now.finger }));
          onPick(id);
        })}
      </div>
      {frame.width > 0
        ? floating({
            frame,
            boxOf: () => ({
              x0: at.x - FINGER_PX,
              y0: at.y - FINGER_PX,
              x1: at.x + FINGER_PX,
              y1: at.y + FINGER_PX,
            }),
          })
        : null}
    </div>
  );
}
