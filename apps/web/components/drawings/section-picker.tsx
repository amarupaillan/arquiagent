"use client";

import type { PlanDoc } from "@arquiagent/plan-contract";
import { type Doc, planDrawing } from "@arquiagent/plan-core";
import type { SectionLine } from "@arquiagent/scene-core/drawings";
import { type PointerEvent, useMemo, useState } from "react";

type Point = SectionLine["a"];

/** Casi derecha quiere decir derecha. */
const STRAIGHT_DEG = 7;

/** Endereza una línea que quedó casi horizontal o casi vertical. */
export function straight(a: Point, b: Point): Point {
  const angle = (Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180) / Math.PI;
  if (angle < STRAIGHT_DEG) return { x: b.x, y: a.y };
  if (angle > 90 - STRAIGHT_DEG) return { x: a.x, y: b.y };
  return b;
}

/** El plano en chico para rayar por dónde pasa el corte. Con dedo, lápiz o mouse. */
export function SectionPicker({
  doc,
  line,
  onLine,
}: {
  doc: PlanDoc;
  line: SectionLine | null;
  onLine: (line: SectionLine) => void;
}) {
  const drawing = useMemo(() => planDrawing(doc as Doc), [doc]);
  const [draft, setDraft] = useState<{ a: Point; b: Point; pointer: number } | null>(null);
  const { min_x, min_y, max_x, max_y } = drawing.bounds;
  const wide = Math.max(max_x - min_x, max_y - min_y);
  const thin = wide / 400;

  const at = (event: PointerEvent<SVGSVGElement>): Point | null => {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const path = (points: readonly Point[]): string =>
    `M${points.map((p) => `${p.x} ${p.y}`).join("L")}`;
  const shown = draft ? { a: draft.a, b: draft.b } : line;

  return (
    <svg
      viewBox={`${min_x} ${min_y} ${max_x - min_x} ${max_y - min_y}`}
      className="border-ink/14 aspect-square w-full touch-none max-lg:max-w-96 rounded-lg border bg-white"
      role="img"
      aria-label="Plano para dibujar la línea del corte"
      style={{ cursor: "crosshair", fontFamily: "var(--font-plan)" }}
      fill="none"
      stroke="#17222a"
      strokeWidth={thin}
      onPointerDown={(event) => {
        const a = at(event);
        if (!a || draft || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDraft({ a, b: a, pointer: event.pointerId });
      }}
      onPointerMove={(event) => {
        const b = at(event);
        if (b && draft?.pointer === event.pointerId)
          setDraft({ ...draft, b: straight(draft.a, b) });
      }}
      onPointerUp={(event) => {
        if (draft?.pointer !== event.pointerId) return;
        setDraft(null);
        // Un toque suelto no es una línea.
        if (Math.hypot(draft.b.x - draft.a.x, draft.b.y - draft.a.y) > wide / 20) {
          onLine({ a: draft.a, b: draft.b });
        }
      }}
      onPointerCancel={() => setDraft(null)}
    >
      {drawing.walls
        .filter((wall) => wall.kind !== "demolish")
        .map((wall) => (
          <path key={wall.id} d={`${path(wall.polygon)}Z`} fill="#17222a" />
        ))}
      {drawing.openings.map((opening) => (
        <path key={opening.id} d={`${path(opening.gap)}Z`} fill="#fff" />
      ))}
      {drawing.equipment.map((item) => (
        <path key={item.id} d={`${path(item.polygon)}Z`} stroke="#4d5a63" />
      ))}
      {shown ? (
        <g stroke="#b3372b" strokeWidth={thin * 3} strokeLinecap="round">
          <path d={path([shown.a, shown.b])} />
          {[shown.a, shown.b].map((end, i) => (
            <path key={i} d={arrow(shown, line?.flip === true && !draft, end, wide / 22)} />
          ))}
        </g>
      ) : null}
    </svg>
  );
}

/** Hacia dónde mira el corte. */
function arrow({ a, b }: { a: Point; b: Point }, flip: boolean, end: Point, size: number): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return "";
  const k = flip ? -size : size;
  const [dx, dy] = [((b.y - a.y) / length) * k, (-(b.x - a.x) / length) * k];
  const tip = { x: end.x + dx, y: end.y + dy };
  const wing = (side: number): string =>
    `L${tip.x - dx * 0.45 - dy * side} ${tip.y - dy * 0.45 + dx * side}`;
  return `M${end.x} ${end.y}L${tip.x} ${tip.y}${wing(0.35)}M${tip.x} ${tip.y}${wing(-0.35)}`;
}
