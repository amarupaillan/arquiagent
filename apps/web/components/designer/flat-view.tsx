"use client";

import { partAt, type PieceView, type ViewShape } from "@arquiagent/scene-core";
import { useRef } from "react";

/** Lo que alcanza el lápiz alrededor de una parte delgada, en pantalla. */
const REACH_PX = 14;

const keyOf = (s: ViewShape): string =>
  "r" in s ? `${s.part} ${s.cu} ${s.cv} ${s.r}` : `${s.part} ${s.u} ${s.v} ${s.w} ${s.h}`;

const cm = (mm: number): string => `${String(Math.round(mm) / 10).replace(".", ",")} cm`;

interface Props {
  view: PieceView;
  /** La misma vista antes de la propuesta: lo que no estaba se pinta en azul. */
  before?: PieceView | undefined;
  selected: string | null;
  onPick: (part: string | null) => void;
}

export function FlatView({ view, before, selected, onPick }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const { box, shapes } = view;
  const margin = Math.max(box.w, box.h) * 0.08 + 40;
  const old = before && new Set(before.shapes.map(keyOf));
  const text = Math.max(box.w, box.h) * 0.035;
  return (
    <svg
      ref={svg}
      role="img"
      aria-label={`Ancho ${cm(box.w)}, alto ${cm(box.h)}`}
      className="h-full w-full touch-none select-none"
      viewBox={`${box.u - margin} ${box.v - margin} ${box.w + 2 * margin} ${box.h + 2 * margin}`}
      onPointerUp={(event) => {
        const matrix = svg.current?.getScreenCTM();
        if (!matrix) return;
        const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        onPick(partAt(view, at.x, at.y, REACH_PX / matrix.a) ?? null);
      }}
    >
      {shapes.map((shape, i) => {
        const paint = {
          className:
            shape.part === selected
              ? "fill-pencil/35 stroke-pencil"
              : old && !old.has(keyOf(shape))
                ? "fill-pencil/15 stroke-pencil"
                : "fill-white stroke-ink",
          strokeWidth: shape.part === selected ? 2.5 : 1,
          vectorEffect: "non-scaling-stroke" as const,
        };
        return "r" in shape ? (
          <circle key={i} cx={shape.cu} cy={shape.cv} r={shape.r} {...paint} />
        ) : (
          <rect key={i} x={shape.u} y={shape.v} width={shape.w} height={shape.h} {...paint} />
        );
      })}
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
