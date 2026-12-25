"use client";

import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";
import { useMemo } from "react";

import type { Entry } from "../../lib/compare/comparison";
import { LOOK } from "../../lib/compare/kinds";
import { type Mark, marksOf, movesOf } from "../../lib/compare/marks";
import { planExtras } from "../plan/extras";
import type { Point } from "../plan/geometry";
import { planFrame, PlanView, viewBoxOf } from "../plan/plan-view";

interface Version {
  doc: Doc;
  name: string;
}
type Bounds = Drawing["bounds"];

const joined = (a: Bounds, b: Bounds): Bounds => ({
  min_x: Math.min(a.min_x, b.min_x),
  min_y: Math.min(a.min_y, b.min_y),
  max_x: Math.max(a.max_x, b.max_x),
  max_y: Math.max(a.max_y, b.max_y),
});
const drawn = (drawing: Drawing): boolean =>
  drawing.walls.length > 0 || drawing.equipment.length > 0;

/** Los dos planos con lo que cambió encima, a la misma escala y en el mismo encuadre. */
export function PlanPair({
  before,
  after,
  entries,
  over,
  picked,
  onPick,
}: {
  before: Version;
  after: Version;
  entries: readonly Entry[];
  /** Encimados en un solo dibujo. */
  over: boolean;
  picked: number | null;
  onPick: (n: number) => void;
}) {
  const made = useMemo(() => {
    const drawings = [planDrawing(before.doc), planDrawing(after.doc)] as const;
    const whole = joined(drawings[0].bounds, drawings[1].bounds);
    const span = Math.max(whole.max_x - whole.min_x, whole.max_y - whole.min_y);
    // Media pantalla de iPad mide unos 520 px: así la letra no baja de 11.
    const minText = over ? span / 75 : span / 48;
    const frames = [planFrame(drawings[0], minText), planFrame(drawings[1], minText)] as const;
    const view = joined(frames[0].view, frames[1].view);
    const radius = span / (over ? 62 : 42);
    const side = (index: 0 | 1, doc: Doc) => {
      const drawing = drawings[index];
      const extras = planExtras(doc, drawing, frames[index], minText);
      const text = Math.max(drawing.text_mm, minText);
      const from = index === 0 ? "before" : "after";
      return {
        drawing,
        frame: { ...frames[index], view },
        extras,
        marks: marksOf(doc, drawing, entries, from, radius, extras.rooms, text),
      };
    };
    return { minText, view, radius, old: side(0, before.doc), now: side(1, after.doc) };
  }, [before.doc, after.doc, entries, over]);

  const { minText, view, radius, old, now } = made;
  const layer = (marks: readonly Mark[], moves: ReadonlyArray<[Point, Point]> = []) => (
    <MarkLayer {...{ view, radius, marks, moves, picked, onPick }} />
  );
  const plan = (side: typeof old, name: string) => (
    <PlanView
      drawing={side.drawing}
      frame={side.frame}
      extras={side.extras}
      minTextMm={minText}
      label={`Plano de la ${name}`}
      className="block h-auto w-full"
    />
  );

  if (over && drawn(now.drawing)) {
    // De antes, solo lo que ya no está o estaba en otro lugar: lo demás taparía el plano.
    const gone = old.marks.filter((mark) => mark.kind === "removed" || mark.kind === "moved");
    const faded = gone.map((mark) =>
      // El número de lo movido va donde quedó, no dos veces.
      mark.kind === "moved" ? { ...mark, hollow: true } : mark,
    );
    return (
      <figure className="lamina bg-sheet shadow-card rounded-xl p-2">
        <figcaption className="px-2 pt-1 font-medium">
          {after.name}, con lo que cambió desde la {before.name.toLowerCase()}
        </figcaption>
        <div className="relative">
          {plan(now, after.name)}
          {layer([...faded, ...now.marks], movesOf(old.marks, now.marks))}
        </div>
      </figure>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(
        [
          [old, before.name],
          [now, after.name],
        ] as const
      ).map(([side, name], index) => (
        <figure key={index} className="lamina bg-sheet shadow-card min-w-0 rounded-xl p-2">
          <figcaption className="px-2 pt-1 font-medium">{name}</figcaption>
          {drawn(side.drawing) ? (
            <div className="relative">
              {plan(side, name)}
              {layer(side.marks)}
            </div>
          ) : (
            <p className="text-ink-soft grid min-h-48 place-content-center">En blanco</p>
          )}
        </figure>
      ))}
    </div>
  );
}

const path = (shape: readonly Point[]): string => shape.map((p) => `${p.x},${p.y}`).join(" ");

function MarkLayer({
  view,
  radius,
  marks,
  moves,
  picked,
  onPick,
}: {
  view: Bounds;
  radius: number;
  marks: ReadonlyArray<Mark & { hollow?: boolean }>;
  moves: ReadonlyArray<[Point, Point]>;
  picked: number | null;
  onPick: (n: number) => void;
}) {
  const width = radius * 0.24;
  // Con uno elegido en la lista, los demás se apagan.
  const dim = (n: number): number => (picked === null || picked === n ? 1 : 0.25);
  return (
    <svg
      viewBox={viewBoxOf(view)}
      // La lista dice lo mismo en palabras, y ahí se puede elegir con el teclado.
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
    >
      {marks.map(({ n, kind, id, shapes, hollow }) => {
        const { colour, dash } = LOOK[kind];
        const pattern = hollow ? [3, 2] : dash;
        return (
          <g key={`${n} ${id} ${hollow}`} opacity={dim(n)} onClick={() => onPick(n)}>
            {shapes.map((shape, index) => (
              <polygon
                key={index}
                points={path(shape)}
                fill={colour}
                fillOpacity={hollow ? 0.06 : 0.2}
                stroke={colour}
                strokeWidth={hollow ? width * 0.7 : width}
                strokeLinejoin="round"
                strokeDasharray={pattern.map((step) => step * width).join(" ") || undefined}
              />
            ))}
          </g>
        );
      })}
      {moves.map(([from, to], index) => (
        <Arrow key={index} from={from} to={to} size={radius} />
      ))}
      {marks.map(({ n, kind, id, at, hollow }) =>
        hollow ? null : (
          <g
            key={`${n} ${id}`}
            opacity={dim(n)}
            className="cursor-pointer"
            onClick={() => onPick(n)}
          >
            <circle
              cx={at.x}
              cy={at.y}
              r={radius}
              fill={LOOK[kind].colour}
              stroke="#fff"
              strokeWidth={radius * 0.14}
            />
            <text
              x={at.x}
              y={at.y + radius * 0.42}
              textAnchor="middle"
              fontSize={radius * (n < 10 ? 1.25 : 1)}
              fontWeight={600}
              fill="#fff"
            >
              {n}
            </text>
          </g>
        ),
      )}
    </svg>
  );
}

function Arrow({ from, to, size }: { from: Point; to: Point; size: number }) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < size) return null;
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const head = size * 0.8;
  const neck = { x: to.x - u.x * head, y: to.y - u.y * head };
  const wing = head * 0.5;
  return (
    <g stroke={LOOK.moved.colour} fill={LOOK.moved.colour}>
      <line x1={from.x} y1={from.y} x2={neck.x} y2={neck.y} strokeWidth={size * 0.18} />
      <polygon
        stroke="none"
        points={path([
          to,
          { x: neck.x - u.y * wing, y: neck.y + u.x * wing },
          { x: neck.x + u.y * wing, y: neck.y - u.x * wing },
        ])}
      />
    </g>
  );
}
