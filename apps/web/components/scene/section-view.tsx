"use client";

import type { Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import type { SpaceInfo } from "@arquiagent/scene-core";
import { type PointerEvent, useState } from "react";

import { NumberField } from "../plan/fields";
import { distanceText } from "../plan/format";
import { moveHandle, moveHanging, type SectionPoint, sectionOf } from "./section";

const WIDTH = 320;
const HEIGHT = 200;
/** A los lados cabe el número del extremo. */
const PAD = 30;
/** Los arrastres van de a 1 cm. */
const STEP = 10;

/** El cielo del recinto visto de lado. Los puntos se arrastran hacia arriba o abajo, o se escriben. */
export function SectionView({
  doc,
  space,
  disabled,
  onOps,
}: {
  doc: PlanDoc;
  space: SpaceInfo;
  disabled: boolean;
  onOps: (ops: Op[]) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; h: number } | null>(null);
  // Mientras se arrastra se dibuja cómo quedaría; la orden sale una sola vez, al soltar.
  const moved = drag ? preview(doc, space, drag) : doc;
  const section = sectionOf(moved, space);
  const all = [...section.line, ...section.hanging.flatMap((h) => h.outline)];
  const [from, to] = [section.line[0]?.u ?? 0, section.line.at(-1)?.u ?? 1];
  // La escala no cambia mientras se arrastra: sale del plano sin tocar.
  const top = Math.max(...sectionOf(doc, space).line.map((p) => p.h), ...all.map((p) => p.h)) + 600;
  const x = (u: number): number => PAD + ((u - from) / Math.max(1, to - from)) * (WIDTH - 2 * PAD);
  const y = (h: number): number => HEIGHT - PAD - (h / top) * (HEIGHT - 2 * PAD);
  const path = (points: readonly SectionPoint[]): string =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.u)} ${y(p.h)}`).join(" ");

  const heightUnder = (event: PointerEvent<SVGElement>): number => {
    const box = (event.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const at = ((event.clientY - box.top) / box.height) * HEIGHT;
    return Math.round((((HEIGHT - PAD - at) / (HEIGHT - 2 * PAD)) * top) / STEP) * STEP;
  };
  const send = (ops: Op[]): void => {
    if (ops.length > 0) onOps(ops);
  };

  return (
    <div className="pt-1.5">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Corte de ${space.name ?? "este recinto"}`}
        className="border-ink/14 text-ink w-full border"
      >
        <path d={`M${PAD} ${y(0)} H${WIDTH - PAD}`} stroke="currentColor" strokeWidth="2" />
        <path
          d={path(section.line)}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={section.assumed ? "6 4" : undefined}
        />
        {[from, to].map((u, i) => {
          const end = section.line[i === 0 ? 0 : section.line.length - 1];
          return end ? (
            <path key={i} d={`M${x(u)} ${y(0)} V${y(end.h)}`} stroke="currentColor" />
          ) : null;
        })}
        {section.hanging.map((item) => (
          <path
            key={item.id}
            d={`${path(item.outline)} Z`}
            className="fill-paper-deep"
            stroke="currentColor"
          />
        ))}
        {section.handles.map((handle) => (
          <g key={handle.id}>
            <text
              x={x(handle.u)}
              y={y(handle.h) - 12}
              textAnchor="middle"
              className="fill-ink text-xs"
            >
              {section.assumed ? "≈ " : ""}
              {distanceText(handle.h)}
            </text>
            <circle
              cx={x(handle.u)}
              cy={y(handle.h)}
              r="9"
              className="fill-pencil cursor-ns-resize touch-none"
              onPointerDown={(event) => {
                if (disabled) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({ id: handle.id, h: handle.h });
              }}
              onPointerMove={(event) => {
                if (drag?.id === handle.id) setDrag({ id: handle.id, h: heightUnder(event) });
              }}
              onPointerUp={() => {
                if (!drag) return;
                // Un toque sin mover no cambia nada.
                if (drag.h !== sectionOf(doc, space).handles.find((h) => h.id === drag.id)?.h) {
                  send(moveHandle(doc, space, drag.id, drag.h));
                }
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
            />
          </g>
        ))}
      </svg>
      <p className="text-ink-soft flex justify-between text-sm">
        <span>{section.ends[0]}</span>
        <span>{section.ends[1]}</span>
      </p>
      <div className="grid grid-cols-2 gap-1.5 pt-1.5">
        {section.handles.map((handle) => (
          <NumberField
            key={handle.id}
            label={handle.name}
            name={`Altura: ${handle.name}`}
            mm={handle.h}
            assumed={section.assumed}
            disabled={disabled}
            onChange={(h) => send(moveHandle(doc, space, handle.id, h))}
          />
        ))}
        {section.hanging.map((item) => (
          <NumberField
            key={item.id}
            label={item.name}
            mm={item.value}
            zero
            disabled={disabled}
            onChange={(next) => send(moveHanging(space, item, next))}
          />
        ))}
      </div>
    </div>
  );
}

/** El plano como quedaría, solo para dibujar. */
function preview(doc: PlanDoc, space: SpaceInfo, drag: { id: string; h: number }): PlanDoc {
  const ceilings = { ...doc.ceilings };
  for (const op of moveHandle(doc, space, drag.id, drag.h)) {
    if (op.op === "ceiling.set") {
      const old = ceilings[op.id];
      if (old && op.patch.shape) ceilings[op.id] = { ...old, shape: op.patch.shape };
    } else if (op.op === "ceiling.add") {
      ceilings["preview"] = { id: "preview", space_id: space.id, shape: op.shape };
    }
  }
  return { ...doc, ceilings };
}
