"use client";

import { type PointerEvent, useMemo, useRef, useState } from "react";

import type { Trace } from "../../../lib/imports/contract";
import type { Point } from "../geometry";
import type { OverlayFrame } from "../plan-canvas";
import { type Area, areaBetween, indexEnds, pathsNear } from "./snap";

/** El imán agarra a esta distancia del dedo, px. */
const SNAP_PX = 22;
/** Un rectángulo más chico que esto fue un toque, px. */
const LEAST_PX = 24;
const LOUPE_PX = 132;
const LOUPE_ZOOM = 3;

interface LayerProps {
  trace: Trace;
  mmPerUnit: number;
  frame: OverlayFrame;
}

/** Del dedo a unidades del dibujo original. */
function pointIn(event: PointerEvent<SVGSVGElement>, mmPerUnit: number): Point | null {
  const matrix = event.currentTarget.getScreenCTM();
  if (!matrix) return null;
  const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: at.x / mmPerUnit, y: at.y / mmPerUnit };
}

/**
 * Un dedo apunta y dos agrandan: al llegar el segundo se suelta lo que se estaba apuntando. `fingers`
 * es cuántos hay abajo.
 */
function useOneFinger() {
  const down = useRef(new Set<number>());
  return {
    press(event: PointerEvent<SVGSVGElement>): boolean {
      event.stopPropagation();
      down.current.add(event.pointerId);
      event.currentTarget.setPointerCapture(event.pointerId);
      return down.current.size === 1;
    },
    /** true: es el único dedo. */
    alone: (event: PointerEvent): boolean =>
      down.current.size === 1 && down.current.has(event.pointerId),
    release(event: PointerEvent): boolean {
      const only = down.current.size === 1;
      return down.current.delete(event.pointerId) && only;
    },
  };
}

const LAYER = "cursor-crosshair touch-none";

/** Marcar dos puntos de los que se conoce la distancia, con imán a las puntas de las líneas. */
export function MeasureLayer({
  trace,
  mmPerUnit,
  frame,
  points,
  onPoints,
}: LayerProps & { points: readonly Point[]; onPoints: (points: Point[]) => void }) {
  const ends = useMemo(() => indexEnds(trace), [trace]);
  const fingers = useOneFinger();
  const [aim, setAim] = useState<{ at: Point; snapped: boolean; px: Point } | null>(null);
  const unitPx = frame.pxPerMm * mmPerUnit;

  const follow = (event: PointerEvent<SVGSVGElement>): void => {
    const at = pointIn(event, mmPerUnit);
    if (!at) return;
    const end = ends.nearest(at, SNAP_PX / unitPx);
    const box = event.currentTarget.getBoundingClientRect();
    setAim({
      at: end ?? at,
      snapped: end !== null,
      px: { x: event.clientX - box.left, y: event.clientY - box.top },
    });
  };
  const marks = aim ? [...(points.length === 2 ? [] : points), aim.at] : points;

  return (
    <>
      <svg
        viewBox={frame.viewBox}
        className={`${frame.className} ${LAYER}`}
        role="img"
        aria-label="Toque los dos extremos de una medida que conozca"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          if (fingers.press(event)) follow(event);
          else setAim(null);
        }}
        onPointerMove={(event) => {
          if (aim && fingers.alone(event)) follow(event);
        }}
        onPointerUp={(event) => {
          if (fingers.release(event) && aim) {
            // Con los dos puestos, un toque más empieza de nuevo.
            onPoints(points.length === 2 ? [aim.at] : [...points, aim.at]);
          }
          setAim(null);
        }}
        onPointerCancel={(event) => {
          fingers.release(event);
          setAim(null);
        }}
      >
        <g transform={`scale(${mmPerUnit})`}>
          <Marks points={marks} px={1 / unitPx} />
        </g>
      </svg>
      {aim ? <Loupe trace={trace} aim={aim} unitPx={unitPx} /> : null}
    </>
  );
}

function Marks({ points, px }: { points: readonly Point[]; px: number }) {
  const [a, b] = points;
  return (
    <g stroke="var(--redline)" strokeWidth={2.5 * px} fill="none">
      {a && b ? <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null}
      {points.map((point, index) => (
        <g key={index}>
          <circle cx={point.x} cy={point.y} r={9 * px} fill="var(--sheet)" fillOpacity={0.6} />
          <circle cx={point.x} cy={point.y} r={2 * px} fill="var(--redline)" />
        </g>
      ))}
    </g>
  );
}

/** Lo que hay debajo del dedo, agrandado y a un lado. */
function Loupe({
  trace,
  aim,
  unitPx,
}: {
  trace: Trace;
  aim: { at: Point; snapped: boolean; px: Point };
  unitPx: number;
}) {
  const half = LOUPE_PX / 2 / (unitPx * LOUPE_ZOOM);
  const px = 1 / (unitPx * LOUPE_ZOOM);
  const { at } = aim;
  const near = pathsNear(trace.paths, at, half);
  // Arriba del dedo; si ahí no cabe, abajo.
  const top = aim.px.y > LOUPE_PX + 48 ? aim.px.y - LOUPE_PX - 44 : aim.px.y + 56;
  return (
    <svg
      aria-hidden="true"
      viewBox={`${at.x - half} ${at.y - half} ${half * 2} ${half * 2}`}
      className="border-ink bg-sheet shadow-card pointer-events-none absolute z-20 rounded-full border-2"
      style={{
        width: LOUPE_PX,
        height: LOUPE_PX,
        left: Math.max(4, aim.px.x - LOUPE_PX / 2),
        top,
      }}
    >
      <path
        d={near.map(([x0, y0, x1, y1]) => `M${x0} ${y0}L${x1} ${y1}`).join("")}
        fill="none"
        stroke="var(--ink)"
        strokeWidth={1.5 * px}
      />
      <g stroke="var(--redline)" strokeWidth={2 * px} fill="none">
        <circle cx={at.x} cy={at.y} r={(aim.snapped ? 10 : 6) * px} />
        <path
          d={`M${at.x - 22 * px} ${at.y}H${at.x + 22 * px}M${at.x} ${at.y - 22 * px}V${at.y + 22 * px}`}
          strokeWidth={px}
        />
      </g>
    </svg>
  );
}

/** Arrastrar un rectángulo para leer solo esa parte. */
export function AreaLayer({
  trace,
  mmPerUnit,
  frame,
  onArea,
}: LayerProps & { onArea: (area: Area) => void }) {
  const fingers = useOneFinger();
  const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
  const px = 1 / (frame.pxPerMm * mmPerUnit);
  const area = drag ? areaBetween(drag.from, drag.to, trace, LEAST_PX * px) : null;
  return (
    <svg
      viewBox={frame.viewBox}
      className={`${frame.className} ${LAYER}`}
      role="img"
      aria-label="Arrastre un rectángulo sobre la parte que quiere leer"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        const at = fingers.press(event) ? pointIn(event, mmPerUnit) : null;
        setDrag(at && { from: at, to: at });
      }}
      onPointerMove={(event) => {
        const to = drag && fingers.alone(event) ? pointIn(event, mmPerUnit) : null;
        if (drag && to) setDrag({ ...drag, to });
      }}
      onPointerUp={(event) => {
        if (fingers.release(event) && area) onArea(area);
        setDrag(null);
      }}
      onPointerCancel={(event) => {
        fingers.release(event);
        setDrag(null);
      }}
    >
      {area ? (
        <rect
          transform={`scale(${mmPerUnit})`}
          x={area[0]}
          y={area[1]}
          width={area[2] - area[0]}
          height={area[3] - area[1]}
          fill="var(--ink)"
          fillOpacity={0.07}
          stroke="var(--ink)"
          strokeWidth={2.5 * px}
          strokeDasharray={`${8 * px} ${5 * px}`}
        />
      ) : null}
    </svg>
  );
}
