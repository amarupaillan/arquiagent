"use client";

import { useMemo } from "react";

import type { Reading } from "../../../lib/imports/contract";
import type { Point } from "../geometry";
import { NONE } from "../left-bar/layers";
import { PlanCanvas } from "../plan-canvas";
import { useZoom, ZoomControls } from "../zoom-pane";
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
    <div className="bg-sheet absolute inset-0 [&_svg[role=img]>polygon]:fill-transparent">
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
        hidden={NONE}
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
          ) : null
        }
      />
      <div className="absolute right-2 bottom-2 z-10">
        <ZoomControls label="Dibujo" zoom={zoom} />
      </div>
    </div>
  );
}
