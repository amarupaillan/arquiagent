"use client";

import type { Point } from "../geometry";
import { track } from "../move/track";
import type { Placer } from "./use-placing";

/**
 * Va encima del plano o de la maqueta mientras se elige dónde queda un producto: ahí tocar es ponerlo, y
 * no elegir otra pieza ni girar la vista. Con el dedo se ve la sombra y se suelta donde va.
 */
export function PlaceLayer({
  placing,
  pointAt,
}: {
  placing: Placer;
  pointAt: (x: number, y: number) => Point | null;
}) {
  const { product } = placing;
  if (product === null || placing.dragging) return null;
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 z-20 cursor-crosshair touch-none"
      onPointerMove={(event) => {
        // El mouse y el lápiz muestran la sombra antes de tocar.
        if (event.buttons === 0) placing.see(product, pointAt(event.clientX, event.clientY));
      }}
      onPointerLeave={(event) => {
        if (event.buttons === 0) placing.clearGhost();
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        let at = { x: event.clientX, y: event.clientY };
        placing.see(product, pointAt(at.x, at.y));
        const put = (): void => placing.drop(product, pointAt(at.x, at.y));
        track(event.nativeEvent, {
          onStart: () => undefined,
          onMove: (next) => {
            at = next;
            placing.see(product, pointAt(at.x, at.y));
          },
          onDrop: put,
          onTap: put,
          onCancel: placing.clearGhost,
        });
      }}
    />
  );
}
