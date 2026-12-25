"use client";

import {
  dragged,
  type Grab,
  partAt,
  partRect,
  type PieceView,
  type Rect,
  type ViewShape,
} from "@arquiagent/scene-core";
import { type PointerEvent, useEffect, useRef, useState } from "react";

/** Lo que alcanza el lápiz alrededor de una parte delgada, en pantalla. */
const REACH_PX = 14;
/** Menos que esto es un toque y no un arrastre. */
const SLOP_PX = 8;
/** Un lado más corto que esto no lleva manillas en sus puntas: taparían dónde tomarla. */
const HANDLES_FROM_PX = 48;
const SNAP_PX = 10;

const keyOf = (s: ViewShape): string =>
  "r" in s ? `${s.part} ${s.cu} ${s.cv} ${s.r}` : `${s.part} ${s.u} ${s.v} ${s.w} ${s.h}`;

const cm = (mm: number): string => `${String(Math.round(mm) / 10).replace(".", ",")} cm`;

interface Props {
  view: PieceView;
  /** La misma vista antes de la propuesta: lo que no estaba se pinta en azul. */
  before?: PieceView | undefined;
  selected: string | null;
  onPick: (part: string | null) => void;
  /** Soltó una parte movida o estirada. null: solo se mira. */
  onDrop: ((part: string, rect: Rect) => void) | null;
  /** Cómo queda la parte si se suelta ahí: una redonda engorda parejo, no como se tiró. */
  preview: (part: string, rect: Rect) => Rect;
}

interface Drag {
  pointer: number;
  type: string;
  part: string | undefined;
  grab: Grab;
  from: Rect | undefined;
  x: number;
  y: number;
  /** Dónde va quedando. Sin dato: todavía es un toque. */
  now?: Rect;
}

export function FlatView({ view, before, selected, onPick, onDrop, preview }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [ghost, setGhost] = useState<Rect | null>(null);
  /** Píxeles por milímetro. */
  const [scale, setScale] = useState(0);
  const { box, shapes } = view;
  const margin = Math.max(box.w, box.h) * 0.08 + 40;
  const old = before && new Set(before.shapes.map(keyOf));
  const text = Math.max(box.w, box.h) * 0.035;

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const measure = (): void => setScale(element.getScreenCTM()?.a ?? 0);
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    measure();
    return () => watch.disconnect();
  }, [box.w, box.h]);

  const at = (event: PointerEvent): { x: number; y: number; px: number } | null => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y, px: 1 / matrix.a };
  };

  const chosen = selected === null ? undefined : partRect(view, selected);
  const handles: { grab: Grab; u: number; v: number }[] = [];
  if (chosen && onDrop && scale > 0) {
    const { u, v, w, h } = chosen;
    if (w * scale >= HANDLES_FROM_PX) {
      handles.push({ grab: "left", u, v: v + h / 2 }, { grab: "right", u: u + w, v: v + h / 2 });
    }
    if (h * scale >= HANDLES_FROM_PX) {
      handles.push({ grab: "top", u: u + w / 2, v }, { grab: "bottom", u: u + w / 2, v: v + h });
    }
  }

  const cancel = (): void => {
    drag.current = null;
    setGhost(null);
  };
  const down = (event: PointerEvent): void => {
    const held = drag.current;
    // El lápiz le gana a la mano apoyada; un segundo dedo suelta lo que iba.
    if (held && !(event.pointerType === "pen" && held.type !== "pen")) {
      if (held.type === "touch" && event.pointerType === "touch") cancel();
      return;
    }
    const point = at(event);
    if (!point) return;
    const handle = handles.find(
      (h) => Math.hypot(h.u - point.x, h.v - point.y) <= REACH_PX * point.px,
    );
    const part = handle
      ? (selected ?? undefined)
      : partAt(view, point.x, point.y, REACH_PX * point.px);
    event.currentTarget.setPointerCapture(event.pointerId);
    setGhost(null);
    drag.current = {
      pointer: event.pointerId,
      type: event.pointerType,
      part,
      grab: handle?.grab ?? "move",
      from: part === undefined ? undefined : partRect(view, part),
      x: point.x,
      y: point.y,
    };
  };
  const move = (event: PointerEvent): void => {
    const held = drag.current;
    if (!onDrop || held?.pointer !== event.pointerId || !held.part || !held.from) return;
    const point = at(event);
    if (!point) return;
    const [du, dv] = [point.x - held.x, point.y - held.y];
    if (!held.now && Math.hypot(du, dv) < SLOP_PX * point.px) return;
    held.now = dragged(view, held.part, held.from, held.grab, du, dv, SNAP_PX * point.px);
    setGhost(preview(held.part, held.now));
  };
  const up = (event: PointerEvent): void => {
    const held = drag.current;
    if (held?.pointer !== event.pointerId) return;
    cancel();
    if (held.now && held.part && onDrop) onDrop(held.part, held.now);
    else onPick(held.part ?? null);
  };

  return (
    <svg
      ref={svg}
      role="img"
      aria-label={`Ancho ${cm(box.w)}, alto ${cm(box.h)}`}
      className="h-full w-full touch-none select-none"
      viewBox={`${box.u - margin} ${box.v - margin} ${box.w + 2 * margin} ${box.h + 2 * margin}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
    >
      {shapes.map((shape, i) => {
        const paint = {
          className:
            shape.part === selected
              ? "fill-pencil/35 stroke-pencil"
              : old && !old.has(keyOf(shape))
                ? "fill-pencil/15 stroke-pencil"
                : "fill-sheet stroke-ink",
          strokeWidth: shape.part === selected ? 2.5 : 1,
          vectorEffect: "non-scaling-stroke" as const,
        };
        return "r" in shape ? (
          <circle key={i} cx={shape.cu} cy={shape.cv} r={shape.r} {...paint} />
        ) : (
          <rect key={i} x={shape.u} y={shape.v} width={shape.w} height={shape.h} {...paint} />
        );
      })}
      {ghost ? (
        <>
          <rect
            x={ghost.u}
            y={ghost.v}
            width={ghost.w}
            height={ghost.h}
            className="stroke-pencil fill-pencil/20"
            strokeWidth={2}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={ghost.u + ghost.w / 2}
            y={ghost.v - text * 0.5}
            fontSize={text}
            textAnchor="middle"
            className="fill-pencil font-semibold"
          >
            {`${cm(ghost.w)} × ${cm(ghost.h)}`}
          </text>
        </>
      ) : (
        handles.map(({ grab, u, v }) => (
          // Un punto de tamaño fijo en pantalla, con cualquier escala.
          <path
            key={grab}
            d={`M ${u} ${v} h 0.01`}
            className="stroke-pencil"
            strokeWidth={16}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))
      )}
      <text
        x={box.u + box.w / 2}
        y={box.v + box.h + margin * 0.6}
        fontSize={text}
        textAnchor="middle"
        className="fill-ink-soft"
      >
        {cm(box.w)}
      </text>
      <text
        x={box.u - margin * 0.4}
        y={box.v + box.h / 2}
        fontSize={text}
        textAnchor="middle"
        transform={`rotate(-90 ${box.u - margin * 0.4} ${box.v + box.h / 2})`}
        className="fill-ink-soft"
      >
        {cm(box.h)}
      </text>
    </svg>
  );
}
