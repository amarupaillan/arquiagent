"use client";

import type { Drawing } from "@arquiagent/plan-core";
import { type KeyboardEvent, memo, useRef, useState } from "react";

import { distanceText } from "./format";
import type { Point } from "./geometry";
import { outset } from "./matrix";
import type { Piece, PieceInfo } from "./pieces";
import { viewBoxOf } from "./plan-view";
import type { Trace } from "./traces";

export type Tone = "pick" | "look" | "fix";
const TONES: Record<Tone, string> = {
  pick: "var(--pencil)",
  look: "var(--doubt)",
  fix: "var(--redline)",
};

interface SelectionLayerProps {
  view: Drawing["bounds"];
  /** Px por mm. */
  scale: number;
  pieces: readonly Piece[];
  describe: (id: string) => PieceInfo | null;
  selected: string | null;
  marked: readonly string[];
  tone: Tone;
  traces: readonly Trace[];
  /** Sin permiso para cambiar, o mirando una versión anterior. */
  disabled: boolean;
  onPick: (id: string) => void;
}

const text = (polygon: readonly Point[]): string =>
  polygon.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

/**
 * Lo que va sobre el plano y no es parte de él: el borde de lo elegido, dónde estaba lo que se corrió
 * y la lista de piezas para el teclado. Con Tab se llega al plano, con las flechas se pasa de una
 * pieza a otra y con Enter se elige.
 */
export const SelectionLayer = memo(function SelectionLayer(props: SelectionLayerProps) {
  const { view, scale, pieces, selected, marked, traces } = props;
  const px = (value: number): number => value / scale;
  const [current, setCurrent] = useState<string | null>(null);
  const items = useRef(new Map<string, SVGGElement>());
  const reachable = pieces.find((piece) => piece.id === (selected ?? current)) ?? pieces[0];

  const walk = (event: KeyboardEvent, id: string): void => {
    // Sobre la que ya está elegida, Enter queda para "Está bien".
    if (event.key === "Enter" && id === selected) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      props.onPick(id);
      return;
    }
    // Con algo elegido las flechas lo corren (ver `shortcutOf`).
    if (selected !== null) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const at = pieces.findIndex((piece) => piece.id === id);
    const next = pieces[(at + step + pieces.length) % pieces.length];
    if (next) items.current.get(next.id)?.focus();
  };

  const ringed = [
    ...marked.filter((id) => id !== selected).map((id) => ({ id, colour: TONES[props.tone] })),
    ...(selected ? [{ id: selected, colour: TONES.pick }] : []),
  ];

  return (
    <svg
      viewBox={viewBoxOf(view)}
      className="pointer-events-none absolute inset-0 h-full w-full p-3"
      style={{ fontFamily: "var(--font-plan)", fontWeight: 500 }}
    >
      <g aria-hidden="true">
        {ringed.flatMap(({ id, colour }) => {
          const piece = pieces.find((item) => item.id === id);
          return (piece?.shapes ?? []).map((shape, index) => {
            // Un recinto se marca por dentro; lo demás, por fuera, para no tapar su dibujo.
            const inner = piece?.kind === "space";
            const ring = text(outset(shape, px(inner ? -4 : 2.5)));
            return (
              <g key={`${id}-${index}`} fill="none" strokeLinejoin="round">
                <polygon points={ring} stroke="var(--sheet)" strokeWidth={px(4)} />
                <polygon
                  points={ring}
                  stroke={colour}
                  strokeWidth={px(1.7)}
                  fill={colour}
                  fillOpacity={inner ? 0.03 : 0.06}
                  strokeDasharray={inner ? `${px(8)} ${px(5)}` : undefined}
                />
              </g>
            );
          });
        })}
        {traces.map((trace) => (
          <TraceMark key={trace.id} trace={trace} px={px} />
        ))}
      </g>
      {props.disabled ? null : (
        <g role="group" aria-label="Piezas del plano. Con las flechas pasa de una a otra.">
          {pieces.map((piece) => {
            const info = props.describe(piece.id);
            return (
              <g
                key={piece.id}
                ref={(node) => {
                  if (node) items.current.set(piece.id, node);
                  else items.current.delete(piece.id);
                }}
                role="button"
                aria-label={info ? `${info.name}, ${info.size}` : "Pieza"}
                aria-pressed={piece.id === selected}
                tabIndex={piece === reachable ? 0 : -1}
                onFocus={() => setCurrent(piece.id)}
                onKeyDown={(event) => walk(event, piece.id)}
                className="group outline-none"
              >
                {piece.shapes.map((shape, index) => (
                  <polygon
                    key={index}
                    points={text(outset(shape, px(9)))}
                    fill="none"
                    stroke="var(--ink)"
                    strokeWidth={px(2.5)}
                    strokeDasharray={`${px(3)} ${px(4)}`}
                    className="opacity-0 group-focus-visible:opacity-100"
                  />
                ))}
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
});

/** Dónde estaba, una flecha hasta donde quedó y cuánto se corrió. */
function TraceMark({ trace, px }: { trace: Trace; px: (value: number) => number }) {
  const { moved } = trace;
  const length = moved ? Math.hypot(moved.to.x - moved.from.x, moved.to.y - moved.from.y) : 0;
  return (
    <g stroke="var(--pencil)" fill="none">
      {trace.was.map((shape, index) => (
        <polygon
          key={index}
          points={text(shape)}
          strokeWidth={px(1.75)}
          strokeDasharray={`${px(6)} ${px(5)}`}
        />
      ))}
      {moved ? <TraceArrow moved={moved} length={length} px={px} /> : null}
    </g>
  );
}

/** Más corta que esto, la flecha taparía el nombre de la pieza: va dentro de la etiqueta. */
const SHORT_PX = 90;

function TraceArrow({
  moved,
  length,
  px,
}: {
  moved: NonNullable<Trace["moved"]>;
  length: number;
  px: (value: number) => number;
}) {
  const { from, to, bottom } = moved;
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const label = distanceText(moved.mm);
  const size = px(17);
  const short = length < px(SHORT_PX);
  const flat = Math.abs(u.x) >= Math.abs(u.y);
  const wide = label.length * size * 0.52;
  const width = wide + px(short ? 38 : 14);
  // Corta: sobre el borde de abajo de la pieza. Larga: al lado de la flecha.
  const at = short
    ? { x: to.x, y: bottom }
    : {
        x: (from.x + to.x) / 2 + (flat ? 0 : width / 2 + px(10)),
        y: (from.y + to.y) / 2 + (flat ? px(26) : 0),
      };
  const tip = short ? { x: at.x + width / 2 - px(16) + u.x * px(8), y: at.y + u.y * px(8) } : to;
  const tail = short ? { x: tip.x - u.x * px(16), y: tip.y - u.y * px(16) } : from;
  const head = px(short ? 8 : 11);
  const wing = (side: 1 | -1): string =>
    `${tip.x - u.x * head - side * u.y * head * 0.6},${tip.y - u.y * head + side * u.x * head * 0.6}`;
  const arrow = (colour: string) => (
    <>
      <line
        x1={tail.x}
        y1={tail.y}
        x2={tip.x - u.x * head * 0.5}
        y2={tip.y - u.y * head * 0.5}
        stroke={colour}
        strokeWidth={px(2.5)}
      />
      <polygon points={`${tip.x},${tip.y} ${wing(1)} ${wing(-1)}`} fill={colour} stroke="none" />
    </>
  );
  return (
    <>
      {short ? null : arrow("var(--pencil)")}
      <rect
        x={at.x - width / 2}
        y={at.y - size * 0.72}
        width={width}
        height={size * 1.44}
        rx={px(6)}
        fill="var(--pencil)"
        stroke="var(--sheet)"
        strokeWidth={px(2)}
      />
      <text
        x={at.x - (short ? px(12) : 0)}
        y={at.y + size * 0.34}
        textAnchor="middle"
        fontSize={size}
        fill="var(--on-ink)"
        stroke="none"
      >
        {label}
      </text>
      {short ? arrow("var(--on-ink)") : null}
    </>
  );
}
