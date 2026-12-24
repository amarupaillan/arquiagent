"use client";

import type { Drawing } from "@arquiagent/plan-core";
import { useEffect, useRef, useState } from "react";

import { knownTexts, rememberTexts } from "./label-layout";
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
  const [, setAnswered] = useState(0);
  const worker = useRef<Worker | null>(null);
  const asked = useRef(0);

  const big = drawing.equipment.length > BIG_PLAN && typeof Worker !== "undefined";
  const ready = !big || wanted === 0 || knownTexts(drawing, wanted) !== undefined;

  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );

  useEffect(() => {
    if (ready) return;
    const id = (asked.current += 1);
    const here = (worker.current ??= new Worker(new URL("./layout.worker.ts", import.meta.url), {
      type: "module",
    }));
    const answered = ({ data }: MessageEvent<LayoutAnswer>): void => {
      if (data.id !== id) return;
      rememberTexts(drawing, wanted, data.texts);
      setAnswered(id);
    };
    // Sin el otro hilo se calcula acá: demora, pero los nombres quedan bien.
    const failed = (): void => {
      worker.current = null;
      setDone({ drawing, minSize: wanted });
      setAnswered(id);
      failedHere.add(drawing);
    };
    here.addEventListener("message", answered);
    here.addEventListener("error", failed);
    const ask: LayoutAsk = { id, drawing, minSize: wanted };
    here.postMessage(ask);
    return () => {
      here.removeEventListener("message", answered);
      here.removeEventListener("error", failed);
    };
  }, [drawing, wanted, ready]);

  // Lo último que se alcanzó a mostrar: es lo que sigue a la vista mientras llega lo nuevo.
  if (ready && (done.drawing !== drawing || done.minSize !== wanted)) {
    setDone({ drawing, minSize: wanted });
  }
  if (ready || failedHere.has(drawing)) return wanted;
  // Un plano que cambió se acomoda al tiro: nombres de antes sobre piezas corridas confunden.
  if (done.drawing !== drawing) return done.minSize === 0 ? 0 : wanted;
  return done.minSize;
}

const failedHere = new WeakSet<Drawing>();
