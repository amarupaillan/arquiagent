"use client";

import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";

import { changedIds } from "../../lib/plans/state";
import type { DimEdit } from "./dim-target";
import { dimEdit } from "./dim-target";
import { planExtras } from "./extras";
import { type Box, boxOf, type Point } from "./geometry";
import { selectAt, type Tap } from "./hit";
import { boxToScreen, matrixOf, toPlan } from "./matrix";
import {
  type Hidden,
  hiddenIds,
  layeredDrawing,
  layeredExtras,
  layeredPieces,
} from "./left-bar/layers";
import { isNamed } from "./label-layout";
import { MoveLayer } from "./move/move-layer";
import { useCarry } from "./move/use-carry";
import type { Mover } from "./move/use-mover";
import { describePiece, piecesOf } from "./pieces";
import type { Finding } from "./review";
import { FindingMarks, framing, markSpots } from "./finding-marks";
import type { Ghost } from "./place/use-placing";
import { type Ghosts, type PlanFrame, planFrame, PlanView, viewBoxOf } from "./plan-view";
import { SelectionLayer, type Tone } from "./selection-layer";
import type { Trace } from "./traces";
import { type Zoom, ZoomPane } from "./zoom-pane";

/** Alto mínimo de letra en la pantalla, px. */
const MIN_TEXT_PX = 14;
/** Un lápiz que se mueve menos que esto está tocando, px. */
const PEN_TAP_PX = 6;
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

export interface CanvasHandle {
  /** El punto del plano que se ve ahí, en mm. null: fuera del marco. */
  pointAt: (clientX: number, clientY: number) => Point | null;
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
  /** Capas que no se dibujan. Lo elegido, lo marcado y lo propuesto se ven igual. */
  hidden: Hidden;
  marked: readonly string[];
  tone: Tone;
  /** No se puede cambiar: se mira y se agranda, nada más. */
  readOnly: boolean;
  zoom: Zoom;
  /** `at`: el punto que tocó, en mm. Sin él, la eligió con el teclado. */
  onPick: (id: string | null, at?: Point) => void;
  /** El "acá" que dejó marcado, en mm. */
  spot?: Point | null;
  onDim: (edit: DimEdit | null, at: Box) => void;
  /** Para tomar lo elegido con la mano. null: solo se mira, o se está dibujando. */
  mover: Mover | null;
  /** Rodeó algo partiendo de lo elegido o de sus manillas. La vuelta va en mm. */
  onLasso?: ((loop: readonly Point[], pxPerMm: number) => void) | undefined;
  /** Capa del lápiz. Va sobre el plano y debajo de las tarjetas. */
  overlay?: ((frame: OverlayFrame) => ReactNode) | undefined;
  /** Lo que va debajo del plano, como el dibujo de donde salió. */
  underlay?: ((frame: OverlayFrame) => ReactNode) | undefined;
  /** Tarjetas junto a lo elegido. Reciben dónde está la pieza, en px del marco. */
  floating?: ((place: Placing) => ReactNode) | undefined;
  /** Un equipo de la librería que se está poniendo, donde quedaría. */
  ghost?: Ghost | null | undefined;
  /** Avisos de la revisión: un número sobre cada problema. El elegido se trae al medio. */
  findings?: { list: readonly Finding[]; picked: number | null; onPick: (index: number) => void };
  handle?: Ref<CanvasHandle>;
}

export interface Placing {
  frame: { width: number; height: number };
  /** null: la pieza no está en el plano. */
  boxOf: (id: string) => Box | null;
}

/** El plano que se toca: elegir una pieza, tocar una cota, agrandar y recorrer. */
export function PlanCanvas(props: PlanCanvasProps) {
  const { plan, bounds, zoom, handle } = props;
  const { hidden } = props;
  const keep = [...props.changed, ...props.marked, ...(props.selected ? [props.selected] : [])];
  const goneKey = [...hiddenIds(plan.doc, hidden, keep)].join("|");
  // Por su texto: así el plano no se vuelve a calcular en cada toque.
  const gone = useMemo(() => new Set(goneKey === "" ? [] : goneKey.split("|")), [goneKey]);
  const drawing = useMemo(
    () => ({ ...layeredDrawing(plan.drawing, hidden, gone), bounds }),
    [plan.drawing, bounds, hidden, gone],
  );
  const minText = minTextMm(drawing, zoom);
  const frame = useMemo(() => planFrame(drawing, minText), [drawing, minText]);
  const extras = useMemo(
    () => layeredExtras(planExtras(plan.doc, drawing, frame, minText), hidden, gone),
    [plan.doc, drawing, frame, minText, hidden, gone],
  );
  const pieces = useMemo(() => layeredPieces(piecesOf(plan.doc, plan.drawing), gone), [plan, gone]);
  const matrix = matrixOf(frame.view, zoom);
  const over: OverlayFrame = {
    viewBox: viewBoxOf(frame.view),
    className: "absolute inset-0 h-full w-full p-3",
    pxPerMm: matrix.scale,
  };
  const last = useRef<Tap | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useImperativeHandle(handle, () => ({
    pointAt: (x, y) => {
      const box = root.current?.getBoundingClientRect();
      if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
      return toPlan(matrix, { x: x - box.left, y: y - box.top });
    },
  }));
  const drag = useRef<{ x: number; y: number; moved: boolean; down: boolean } | null>(null);

  const carry = useCarry(props.mover);
  const { live } = carry;
  const toScreen = (p: Point): Point => ({
    x: p.x * matrix.scale + matrix.x,
    y: p.y * matrix.scale + matrix.y,
  });
  const shapesOf = (id: string, from = pieces): Point[][] =>
    from.find((item) => item.id === id)?.shapes.map((shape) => shape.map(toScreen)) ?? [];
  // Todo lo que se va con ella: la campana sobre la cocina, las puertas de un muro.
  const going = useMemo(() => {
    if (!live) return null;
    const after = piecesOf(live.doc, planDrawing(live.doc));
    return { after, ids: new Set([live.id, ...changedIds(plan.doc, live.doc)]) };
  }, [live, plan.doc]);

  const { findings } = props;
  /** El lápiz siempre dibuja y su "clic" no llega: si solo tocó un número, se abre aquí. */
  const penOn = useRef<{ index: number; x: number; y: number } | null>(null);
  const spots = useMemo(
    () => (findings ? markSpots(findings.list, pieces) : []),
    [findings, pieces],
  );
  const target = findings?.picked ?? null;
  const measured = zoom.size.width > 0;
  const bring = useEffectEvent((index: number): void => {
    const finding = findings?.list[index];
    const spot = spots.find((item) => item.index === index);
    if (!finding || !spot) return;
    const shapes = pieces.filter(({ id }) => finding.ids.slice(0, 2).includes(id));
    const box = boxOf([spot.at, ...shapes.flatMap((piece) => piece.shapes.flat())]);
    const next = framing(frame.view, zoom.size, box);
    zoom.center(next.zoom, next.rx, next.ry);
  });
  useEffect(() => {
    if (target !== null && measured) bring(target);
  }, [target, measured]);

  const { ghost } = props;
  const ghostShapes = useMemo(() => {
    if (!ghost) return [];
    if (!ghost.doc) return [ghost.outline];
    const pieces = piecesOf(ghost.doc, planDrawing(ghost.doc));
    return pieces.find((item) => item.id === ghost.id)?.shapes ?? [];
  }, [ghost]);

  const screenBox = (id: string): Box | null => {
    const piece = pieces.find((item) => item.id === id);
    return piece ? boxToScreen(matrix, boxOf(piece.shapes.flat())) : null;
  };

  const tap = (at: Point): void => {
    const dim = dimAt(drawing, frame, at, matrix.scale);
    if (dim) {
      const box = boxToScreen(matrix, boxOf([dim.line_a, dim.line_b]));
      props.onDim(dimEdit(plan.doc, dim), box);
      return;
    }
    // Lo elegido pudo cambiar por otro lado (una pregunta, el teclado): manda lo que está marcado.
    const before = last.current && { at: last.current.at, selected: props.selected };
    const next = selectAt(pieces, at, matrix.scale, before);
    last.current = { at, selected: next };
    props.onPick(next, at);
  };

  return (
    <div
      ref={root}
      className="relative h-full min-h-0"
      onPointerDown={(event) => {
        const plain = event.pointerType === "mouse" && event.button === 0;
        drag.current = plain
          ? { x: event.clientX, y: event.clientY, moved: false, down: true }
          : null;
      }}
      onPointerMove={(event) => {
        const from = drag.current;
        if (!from?.down || (event.buttons & 1) === 0) return;
        const [dx, dy] = [from.x - event.clientX, from.y - event.clientY];
        if (!from.moved && Math.hypot(dx, dy) < 5) return;
        zoom.pan(dx, dy);
        drag.current = { x: event.clientX, y: event.clientY, moved: true, down: true };
      }}
      // Lo que se dibuja con el lápiz no avisa que empezó: un arrastre viejo no puede seguir vivo.
      onPointerUp={() => {
        if (drag.current) drag.current.down = false;
      }}
    >
      <ZoomPane label="Plano" attach={zoom.frame} zoom={zoom.zoom} focusable={props.readOnly}>
        <div
          className="absolute inset-0"
          onPointerDownCapture={(event) => {
            const mark =
              event.pointerType === "pen" && event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-finding]")
                : null;
            penOn.current = mark
              ? { index: Number(mark.dataset.finding), x: event.clientX, y: event.clientY }
              : null;
          }}
          onPointerUp={(event) => {
            const from = penOn.current;
            penOn.current = null;
            if (!from || event.pointerType !== "pen") return;
            const moved = Math.hypot(event.clientX - from.x, event.clientY - from.y);
            if (moved < PEN_TAP_PX) findings?.onPick(from.index);
          }}
          onClick={(event) => {
            if (props.readOnly || drag.current?.moved) return;
            const box = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
            if (!box) return;
            tap(toPlan(matrix, { x: event.clientX - box.left, y: event.clientY - box.top }));
          }}
        >
          {props.underlay?.(over)}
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
            onPick={(id) => props.onPick(id)}
          />
          {props.spot ? <SpotMark at={toScreen(props.spot)} /> : null}
          {props.overlay?.(over)}
          {findings && measured ? (
            <FindingMarks
              // El dibujo ya va corrido por el marco: aquí se cuenta desde su esquina.
              spots={spots.map((spot) => {
                const at = toScreen(spot.at);
                return {
                  ...spot,
                  at: { x: at.x + zoom.scroll.left, y: at.y + zoom.scroll.top },
                };
              })}
              picked={target}
              onPick={findings.onPick}
            />
          ) : null}
        </div>
      </ZoomPane>
      {zoom.size.width > 0 && props.mover ? (
        <MoveLayer
          mover={props.mover}
          carry={carry}
          project={toScreen}
          slide={(_, from, to) => ({
            x: (to.x - from.x) / matrix.scale,
            y: (to.y - from.y) / matrix.scale,
          })}
          body={props.selected === null ? [] : shapesOf(props.selected)}
          shapes={going ? [...going.ids].flatMap((id) => shapesOf(id, going.after)) : []}
          onTap={(at) => tap(toPlan(matrix, at))}
          onLasso={(loop) =>
            props.onLasso?.(
              loop.map((at) => toPlan(matrix, at)),
              matrix.scale,
            )
          }
        />
      ) : null}
      {ghost ? (
        <GhostMark
          shapes={ghostShapes.map((s) => s.map(toScreen))}
          wrong={ghost.problem !== null}
        />
      ) : null}
      {drawing.equipment.every(isNamed(drawing, minText)) ? null : (
        <p className="glass text-ink-soft pointer-events-none absolute bottom-3 left-3 rounded-lg px-3 py-1.5 text-base">
          Acerque el plano para ver los nombres.
        </p>
      )}
      {zoom.size.width > 0 ? props.floating?.({ frame: zoom.size, boxOf: screenBox }) : null}
    </div>
  );
}

/** La sombra de lo que se está poniendo. Roja: ahí no cabe. */
function GhostMark({ shapes, wrong }: { shapes: readonly Point[][]; wrong: boolean }) {
  const colour = wrong ? "var(--redline)" : "var(--pencil)";
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 h-full w-full">
      {shapes.map((shape, index) => (
        <polygon
          key={index}
          points={shape.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
          fill={colour}
          fillOpacity={0.18}
          stroke={colour}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

/** Dónde queda "acá". No se toca: lo de abajo sigue a mano. */
function SpotMark({ at }: { at: Point }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="-14 -14 28 28"
      className="text-pencil pointer-events-none absolute size-7"
      style={{ left: at.x - 14, top: at.y - 14 }}
    >
      <circle r="8" className="fill-pencil-soft" stroke="currentColor" strokeWidth="2" />
      <path d="M-13 0H13M0 -13V13" stroke="currentColor" strokeWidth="2" />
    </svg>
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

/** La cota cuyo número está bajo el dedo. */
function dimAt(
  drawing: Drawing,
  frame: PlanFrame,
  at: Point,
  scale: number,
): Drawing["dims"][number] | null {
  let best: Drawing["dims"][number] | null = null;
  let least = DIM_REACH_PX / scale;
  drawing.dims.forEach((dim, index) => {
    const number = frame.dims[index]?.at ?? dim.text.at;
    const away = Math.hypot(at.x - number.x, at.y - number.y);
    if (away < least) {
      best = dim;
      least = away;
    }
  });
  return best;
}
