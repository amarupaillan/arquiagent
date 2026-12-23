import { memo, useMemo } from "react";

import type { Trace } from "../../../lib/imports/contract";
import type { OverlayFrame } from "../plan-canvas";
import { pathData } from "./snap";

/** El dibujo original, en gris suave, debajo de lo que se entendió. */
export function TraceLayer({
  trace,
  mmPerUnit,
  frame,
  strong,
}: {
  trace: Trace;
  mmPerUnit: number;
  frame: OverlayFrame;
  /** Todavía no hay nada encima, o hay que apuntarle: va más oscuro. */
  strong: boolean;
}) {
  const stroke = 1 / Math.max(1e-9, frame.pxPerMm * mmPerUnit);
  return (
    <svg
      aria-hidden="true"
      viewBox={frame.viewBox}
      className={`${frame.className} ${strong ? "text-ink-soft" : "text-line-strong/70"}`}
    >
      <g transform={`scale(${mmPerUnit})`} strokeWidth={stroke}>
        <TraceShapes trace={trace} />
      </g>
    </svg>
  );
}

/** Se dibuja una sola vez: agrandar o corregir no vuelve a armar miles de líneas. */
const TraceShapes = memo(function TraceShapes({ trace }: { trace: Trace }) {
  const data = useMemo(() => pathData(trace.paths), [trace]);
  return (
    <>
      <path d={data} fill="none" stroke="currentColor" />
      <g fill="currentColor" stroke="none" textAnchor="middle">
        {trace.texts.map(({ text, x, y, size, angle }, index) => (
          <text
            key={index}
            transform={`translate(${x} ${y}) rotate(${angle})`}
            y={size * 0.36}
            fontSize={size}
          >
            {text}
          </text>
        ))}
      </g>
    </>
  );
});
