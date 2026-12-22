"use client";

import type { Doc, Drawing } from "@arquiagent/plan-core";
import { type ReactNode, useMemo, useRef } from "react";

import type { DimEdit } from "./dim-target";
import { dimEdit } from "./dim-target";
import { planExtras } from "./extras";
import { type Box, boxOf, type Point } from "./geometry";
import { selectAt, type Tap } from "./hit";
import { boxToScreen, matrixOf, toPlan } from "./matrix";
import { describePiece, piecesOf } from "./pieces";
import { type Ghosts, planFrame, PlanView, viewBoxOf } from "./plan-view";
import { SelectionLayer, type Tone } from "./selection-layer";
import type { Trace } from "./traces";
import { type Zoom, ZoomPane } from "./zoom-pane";

/** Alto mínimo de letra en la pantalla, px. */
const MIN_TEXT_PX = 14;
/** Un número se toca a esta distancia, px. */
const DIM_REACH_PX = 24;

/**
 * Encuadre del plano, para la capa que se ponga encima. Un `svg` con este `viewBox` y esta clase calza
 * exacto con el dibujo, y su `getScreenCTM()` lleva de la pantalla a los milímetros.
 */
export interface OverlayFrame {
  viewBox: string;
  className: string;
  pxPerMm: number;
}

export interface CanvasPlan {
  doc: Doc;
  drawing: Drawing;
}

interface PlanCanvasProps {
  name: string;
  plan: CanvasPlan;
  /** Lo que ocupan juntas la versión de antes y la de ahora: al comparar, el plano no salta. */
  bounds: Drawing["bounds"];
  changed: readonly string[];
  ghosts: Ghosts | null;
  traces: readonly Trace[];
  selected: string | null;
  marked: readonly string[];
  tone: Tone;
  /** No se puede cambiar: se mira y se agranda, nada más. */
  readOnly: boolean;
  zoom: Zoom;
  onPick: (id: string | null) => void;
  onDim: (edit: DimEdit | null, at: Box) => void;
  /** Capa del lápiz. Va sobre el plano y debajo de las tarjetas. */
  overlay?: ((frame: OverlayFrame) => ReactNode) | undefined;
  /** Tarjetas junto a lo elegido. Reciben dónde está la pieza, en px del marco. */
  floating?: ((place: Placing) => ReactNode) | undefined;
}

export interface Placing {
  frame: { width: number; height: number };
  /** null: la pieza no está en el plano. */
  boxOf: (id: string) => Box | null;
}

/** El plano que se toca: elegir una pieza, tocar una cota, agrandar y recorrer. */
export function PlanCanvas(props: PlanCanvasProps) {
  const { plan, bounds, zoom } = props;
  const drawing = useMemo(() => ({ ...plan.drawing, bounds }), [plan.drawing, bounds]);
  const minText = minTextMm(drawing, zoom);
  const frame = useMemo(() => planFrame(drawing, minText), [drawing, minText]);
  const extras = useMemo(
    () => planExtras(plan.doc, drawing, frame, minText),
    [plan.doc, drawing, frame, minText],
  );
  const pieces = useMemo(() => piecesOf(plan.doc, plan.drawing), [plan]);
  const matrix = matrixOf(frame.view, zoom);
  const last = useRef<Tap | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const screenBox = (id: string): Box | null => {
    const piece = pieces.find((item) => item.id === id);
    return piece ? boxToScreen(matrix, boxOf(piece.shapes.flat())) : null;
  };

  const tap = (at: Point): void => {
    const dim = dimAt(drawing, at, matrix.scale, minText);
    if (dim) {
      const box = boxToScreen(matrix, boxOf([dim.line_a, dim.line_b]));
      props.onDim(dimEdit(plan.doc, dim), box);
      return;
    }
    // Lo elegido pudo cambiar por otro lado (una pregunta, el teclado): manda lo que está marcado.
    const before = last.current && { at: last.current.at, selected: props.selected };
    const next = selectAt(pieces, at, matrix.scale, before);
    last.current = { at, selected: next };
    props.onPick(next);
  };

  return (
    <div
      className="relative h-full min-h-0"
      onPointerDown={(event) => {
        const plain = event.pointerType === "mouse" && event.button === 0;
        drag.current = plain ? { x: event.clientX, y: event.clientY, moved: false } : null;
      }}
      onPointerMove={(event) => {
        const from = drag.current;
        if (!from || (event.buttons & 1) === 0) return;
        const [dx, dy] = [from.x - event.clientX, from.y - event.clientY];
        if (!from.moved && Math.hypot(dx, dy) < 5) return;
        zoom.pan(dx, dy);
        drag.current = { x: event.clientX, y: event.clientY, moved: true };
      }}
    >
      <ZoomPane label="Plano" attach={zoom.frame} zoom={zoom.zoom} focusable={props.readOnly}>
        <div
          className="absolute inset-0"
          onClick={(event) => {
            if (props.readOnly || drag.current?.moved) return;
            const box = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
            if (!box) return;
            tap(toPlan(matrix, { x: event.clientX - box.left, y: event.clientY - box.top }));
          }}
        >
          <PlanView
            drawing={drawing}
            changed={props.changed}
            ghosts={props.ghosts}
            label={`Plano ${props.name}`}
            minTextMm={minText}
            extras={extras}
            frame={frame}
            className="absolute inset-0 h-full w-full p-3"
          />
          <SelectionLayer
            view={frame.view}
            scale={matrix.scale}
            pieces={pieces}
            describe={(id) => describePiece(plan.doc, id)}
            selected={props.selected}
            marked={props.marked}
            tone={props.tone}
            traces={props.traces}
            disabled={props.readOnly}
            onPick={props.onPick}
          />
          {props.overlay?.({
            viewBox: viewBoxOf(frame.view),
            className: "absolute inset-0 h-full w-full p-3",
            pxPerMm: matrix.scale,
          })}
        </div>
      </ZoomPane>
      {zoom.size.width > 0 ? props.floating?.({ frame: zoom.size, boxOf: screenBox }) : null}
    </div>
  );
}

/** Cuántos mm del plano tiene que medir la letra para verse de 14 px con el zoom de ahora. */
function minTextMm(drawing: Drawing, zoom: Zoom): number {
  const { width, height } = zoom.size;
  if (width === 0 || height === 0) return 0;
  const b = drawing.bounds;
  // Con el margen interior del marco (p-3) y algo de holgura para lo que sale afuera.
  const scale =
    zoom.zoom * Math.min((width - 24) / (b.max_x - b.min_x), (height - 24) / (b.max_y - b.min_y));
  return scale > 0 ? (MIN_TEXT_PX * 1.08) / scale : 0;
}

/** La cota cuyo número está bajo el dedo. El número va al medio de su línea, corrido hacia afuera. */
function dimAt(
  drawing: Drawing,
  at: Point,
  scale: number,
  minText: number,
): Drawing["dims"][number] | null {
  const text = Math.max(drawing.text_mm, minText * 0.92);
  let best: Drawing["dims"][number] | null = null;
  let least = DIM_REACH_PX / scale;
  for (const dim of drawing.dims) {
    const [dx, dy] = [dim.line_b.x - dim.line_a.x, dim.line_b.y - dim.line_a.y];
    const upright = Math.abs(dy) > Math.abs(dx);
    const number = {
      x: (dim.line_a.x + dim.line_b.x) / 2 - (upright ? text * 0.6 : 0),
      y: (dim.line_a.y + dim.line_b.y) / 2 - (upright ? 0 : text * 0.6),
    };
    const away = Math.hypot(at.x - number.x, at.y - number.y);
    if (away < least) {
      best = dim;
      least = away;
    }
  }
  return best;
}
