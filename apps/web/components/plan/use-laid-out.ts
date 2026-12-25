"use client";

import type { Drawing } from "@arquiagent/plan-core";
import { useEffect, useState } from "react";

import { knownTexts, type PlanTexts, rememberTexts } from "./label-layout";
import type { LayoutAnswer, LayoutAsk } from "./layout.worker";

/** Desde cuántos equipos acomodar los nombres se siente: menos que esto se hace al tiro. */
export const BIG_PLAN = 80;

/**
 * El tamaño de letra con el que se puede dibujar ya. Acomodar cientos de nombres toma segundos en un
 * iPad: en un plano grande se hace en otro hilo, y mientras tanto el plano sigue a la vista y se puede
 * usar, con los nombres del tamaño de antes (al abrir, los del papel). El lugar que se elige es el
 * mismo que si se calculara acá.
 */
export function useLaidOut(drawing: Drawing, wanted: number): number {
  const [done, setDone] = useState({ drawing, minSize: 0 });
  const [, setAnswered] = useState<PlanTexts | null>(null);

  const big = drawing.equipment.length > BIG_PLAN && typeof Worker !== "undefined";
  const ready =
    !big || wanted === 0 || failed.has(drawing) || knownTexts(drawing, wanted) !== undefined;

  // Un hilo por pedido, que se cierra al contestar o cuando se pide otra cosa: así no queda ocupando
  // memoria ni calculando un tamaño que ya no sirve.
  useEffect(() => {
    if (ready) return;
    const other = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    other.addEventListener("message", ({ data }: MessageEvent<LayoutAnswer>) => {
      rememberTexts(drawing, wanted, data.texts);
      setAnswered(data.texts);
      other.terminate();
    });
    // Sin el otro hilo se calcula acá: demora, pero los nombres quedan bien.
    other.addEventListener("error", () => {
      failed.add(drawing);
      setDone({ drawing, minSize: wanted });
    });
    const ask: LayoutAsk = { drawing, minSize: wanted };
    other.postMessage(ask);
    return () => other.terminate();
  }, [drawing, wanted, ready]);

  // Lo último que se alcanzó a mostrar: es lo que sigue a la vista mientras llega lo nuevo.
  if (ready && (done.drawing !== drawing || done.minSize !== wanted)) {
    setDone({ drawing, minSize: wanted });
  }
  if (ready) return wanted;
  // Un plano que cambió se acomoda al tiro: nombres de antes sobre piezas corridas confunden.
  if (done.drawing !== drawing) return done.minSize === 0 ? 0 : wanted;
  return done.minSize;
}

const failed = new WeakSet<Drawing>();
