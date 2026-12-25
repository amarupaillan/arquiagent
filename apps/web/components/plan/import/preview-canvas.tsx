"use client";

import { useEffect, useEffectEvent, useMemo, useRef } from "react";

import type { ImportPiece, LooseText, Reading } from "../../../lib/imports/contract";
import { boxOf, type Point } from "../geometry";
import { matrixOf } from "../matrix";
import { type OverlayFrame, PlanCanvas } from "../plan-canvas";
import { useZoom, type Zoom, ZoomControls } from "../zoom-pane";
import { noteAt, type Preview } from "./edits";
import { AreaLayer, MeasureLayer } from "./pointer-layer";
import type { Area } from "./snap";
import { TraceLayer } from "./trace-layer";

export type Mode = "look" | "measure" | "area";

/** Un plano de CAD trae mucho más detalle que un croquis: hay que poder acercarse más. */
const ZOOM_MAX = 10;
const NOTHING: readonly never[] = [];

/** El dibujo original y, encima, lo que se entendió. Se toca una pieza para corregirla. */
export function PreviewCanvas({
  reading,
  area,
  preview,
  mode,
  selected,
  onPick,
  points,
  onPoints,
  onArea,
  asked,
  beside,
}: {
  reading: Reading;
  area: Area | null;
  preview: Preview;
  mode: Mode;
  selected: string | null;
  onPick: (id: string | null) => void;
  points: readonly Point[];
  onPoints: (points: Point[]) => void;
  onArea: (area: Area) => void;
  /** Dónde está, en el trazo, el texto por el que se pregunta. */
  asked: LooseText["at"];
  /** Los equipos que se ofrecen como respuesta. */
  beside: readonly ImportPiece[];
}) {
  const zoom = useZoom(ZOOM_MAX, true);
  const { trace } = reading;
  // Sin escala todavía, una unidad del dibujo se trata como un milímetro: solo sirve para mostrarlo.
  const mmPerUnit = reading.scale?.mm_per_unit ?? 1;
  const bounds = useMemo(() => {
    const [x0, y0, x1, y1] = area ?? [0, 0, Math.max(1, trace.width), Math.max(1, trace.height)];
    return {
      min_x: x0 * mmPerUnit,
      min_y: y0 * mmPerUnit,
      max_x: x1 * mmPerUnit,
      max_y: y1 * mmPerUnit,
    };
  }, [area, trace, mmPerUnit]);
  const ids = useMemo(() => preview.pieces.map((piece) => piece.id), [preview.pieces]);
  const doubts = useMemo(() => preview.doubts.map((piece) => piece.id), [preview.doubts]);
  const plan = useMemo(
    () => ({ doc: preview.doc, drawing: preview.drawing }),
    [preview.doc, preview.drawing],
  );
  const layer = { trace, mmPerUnit };
  // Los nombres de recinto se agrandan para que se lean: el toque vale en lo que se ve.
  const pxPerMm =
    zoom.zoom *
    Math.min(
      zoom.size.width / (bounds.max_x - bounds.min_x),
      zoom.size.height / (bounds.max_y - bounds.min_y),
    );
  const textMm = Math.max(preview.drawing.text_mm, 14 / Math.max(1e-9, pxPerMm));

  return (
    // Los equipos van sin relleno: así se ve el dibujo original que tienen debajo.
    <div className="lamina bg-sheet absolute inset-0 [&_svg[role=img]>polygon]:fill-transparent">
      <PlanCanvas
        name="leído del archivo"
        plan={plan}
        bounds={bounds}
        changed={ids}
        ghosts={null}
        traces={NOTHING}
        selected={mode === "look" ? selected : null}
        marked={mode === "look" ? doubts : NOTHING}
        tone="look"
        readOnly={mode !== "look"}
        zoom={zoom}
        onPick={(id, at) => onPick((at && noteAt(preview.drawing, at, textMm)) ?? id)}
        onDim={() => undefined}
        mover={null}
        underlay={(frame) => <TraceLayer {...layer} frame={frame} strong={mode !== "look"} />}
        overlay={(frame) =>
          mode === "measure" ? (
            <MeasureLayer {...layer} frame={frame} points={points} onPoints={onPoints} />
          ) : mode === "area" ? (
            <AreaLayer {...layer} frame={frame} onArea={onArea} />
          ) : asked.length > 0 ? (
            <AskedLayer
              at={asked}
              offered={preview.drawing.equipment
                .filter((item) => beside.some((piece) => piece.id === item.id))
                .map((item) => item.polygon)}
              mmPerUnit={mmPerUnit}
              frame={frame}
              zoom={zoom}
            />
          ) : null
        }
      />
      <div className="absolute right-2 bottom-2 z-10">
        <ZoomControls label="Dibujo" zoom={zoom} />
      </div>
    </div>
  );
}

const SETTLE_MS = 500;
/** Cuánto se ve alrededor de lo que se pregunta: alcanza para reconocer el lugar. */
const AROUND_MM = 3500;

/** El acercamiento que deja a la vista todos los lugares donde está el texto. */
export function closeTo(
  at: LooseText["at"],
  mmPerUnit: number,
  viewBox: string,
  { size, max }: Pick<Zoom, "size" | "max">,
): { zoom: number; rx: number; ry: number } {
  const [x = 0, y = 0, w = 1, h = 1] = viewBox.split(" ").map(Number);
  const view = { min_x: x, min_y: y, max_x: x + w, max_y: y + h };
  const box = boxOf(at.map(([u, v]) => ({ x: u * mmPerUnit, y: v * mmPerUnit })));
  const wide = box.x1 - box.x0 + 2 * AROUND_MM;
  const tall = box.y1 - box.y0 + 2 * AROUND_MM;
  const whole = matrixOf(view, { size, zoom: 1, scroll: { left: 0, top: 0 } });
  const fit = Math.min(size.width / (wide * whole.scale), size.height / (tall * whole.scale));
  const zoom = Math.min(max, Math.max(1, fit));
  const matrix = matrixOf(view, { size, zoom, scroll: { left: 0, top: 0 } });
  return {
    zoom,
    rx: (((box.x0 + box.x1) / 2) * matrix.scale + matrix.x) / (size.width * zoom),
    ry: (((box.y0 + box.y1) / 2) * matrix.scale + matrix.y) / (size.height * zoom),
  };
}

/** Lo que se pregunta, en un círculo, y pintado el equipo que se ofrece. No recibe toques. */
function AskedLayer({
  at,
  offered,
  mmPerUnit,
  frame,
  zoom,
}: {
  at: LooseText["at"];
  offered: ReadonlyArray<readonly Point[]>;
  mmPerUnit: number;
  frame: OverlayFrame;
  zoom: Zoom;
}) {
  const px = 1 / Math.max(1e-9, frame.pxPerMm);
  const where = at.join(" ");
  const asked = useRef({ where: "", until: 0 });
  const measured = zoom.size.width > 0;
  const bring = useEffectEvent((): void => {
    const now = performance.now();
    if (asked.current.where !== where) asked.current = { where, until: now + SETTLE_MS };
    // Al acercarse, los nombres cambian de tamaño y corren el marco: se apunta de nuevo, pero solo
    // al principio. Después manda la persona.
    if (now > asked.current.until) return;
    const next = closeTo(at, mmPerUnit, frame.viewBox, zoom);
    zoom.center(next.zoom, next.rx, next.ry);
  });
  useEffect(() => {
    if (measured) bring();
  }, [where, frame.viewBox, measured]);
  return (
    <svg
      aria-hidden="true"
      viewBox={frame.viewBox}
      className={`${frame.className} pointer-events-none`}
    >
      {offered.map((polygon, index) => (
        <polygon
          key={index}
          points={polygon.map((point) => `${point.x},${point.y}`).join(" ")}
          fill="var(--redline)"
          fillOpacity={0.22}
          stroke="var(--redline)"
          strokeWidth={2 * px}
        />
      ))}
      {at.map(([x, y], index) => (
        <circle
          key={index}
          cx={x * mmPerUnit}
          cy={y * mmPerUnit}
          r={22 * px}
          fill="none"
          stroke="var(--redline)"
          strokeWidth={3.5 * px}
        />
      ))}
    </svg>
  );
}
