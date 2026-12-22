"use client";

import { type Ref, useEffect, useImperativeHandle, useRef } from "react";

import type { View } from "../../../lib/ink/contract";
import type { Reading } from "../../../lib/ink/recognise";
import type { Stroke } from "../../../lib/ink/strokes";
import type { InkDoc } from "../../../lib/ink/targets";
import { createInkSurface, type InkSurface } from "./surface";

export type InkHandle = Pick<InkSurface, "undo" | "dismiss" | "finish" | "snapshot">;

export interface InkLayerProps {
  doc: InkDoc;
  /** Cómo se está mirando. En 3D no se dibuja: la tinta está en ejes del plano. */
  view: View;
  /** `draw`: también dibuja el mouse. El lápiz dibuja siempre y el dedo siempre mueve. */
  mode: "view" | "draw";
  disabled?: boolean;
  /** Una vez por marca, al hacer una pausa. */
  onReading: (result: Reading, strokes: Stroke[]) => void;
  /** Trazos a la vista: para mostrar "Borrar trazo". */
  onStrokesChange?: (strokes: readonly Stroke[]) => void;
  /**
   * `undo` borra el último trazo; `dismiss` desvanece los ya respondidos; `snapshot` entrega la
   * imagen para la IA. Lo entendido (orden o selección) se desvanece solo.
   */
  ref?: Ref<InkHandle>;
}

/**
 * Lápiz rojo sobre el plano. Va dentro de `ZoomPane`, después de `PlanView`, como hermano del SVG:
 * de él saca la escala. No se anuncia al lector de pantalla porque todo lo que hace el lápiz tiene
 * también un botón.
 */
export function InkLayer({
  doc,
  view,
  mode,
  disabled = false,
  onReading,
  onStrokesChange,
  ref,
}: InkLayerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<InkSurface | null>(null);
  const hooks = useRef({ onReading, onStrokesChange });

  useEffect(() => {
    hooks.current = { onReading, onStrokesChange };
  }, [onReading, onStrokesChange]);

  useEffect(() => {
    if (!canvas.current) return;
    const created = createInkSurface(canvas.current, {
      onReading: ({ result, strokes }) => hooks.current.onReading(result, strokes),
      onChange: (strokes) => hooks.current.onStrokesChange?.(strokes),
    });
    surface.current = created;
    return () => {
      surface.current = null;
      created.dispose();
    };
  }, []);

  const off = disabled || view.kind !== "plan";
  useEffect(() => {
    surface.current?.configure({ doc, mode, disabled: off });
  }, [doc, mode, off]);

  // El plano puede haber cambiado de escala con este dibujo: la tinta se vuelve a calzar.
  useEffect(() => surface.current?.repaint());

  useImperativeHandle(
    ref,
    () => ({
      undo: () => surface.current?.undo() ?? false,
      dismiss: (strokes) => surface.current?.dismiss(strokes),
      finish: () => surface.current?.finish() ?? false,
      snapshot: async (strokes) => (await surface.current?.snapshot(strokes)) ?? null,
    }),
    [],
  );

  return (
    <canvas ref={canvas} aria-hidden="true" className="text-redline pointer-events-none absolute" />
  );
}
