import type { Drawing } from "@arquiagent/plan-core";
import { memo } from "react";

import { type Box, boxOf, type Point } from "./geometry";
import { matrixOf } from "./matrix";
import type { Piece } from "./pieces";
import { type Finding, type FindingLevel, isMarked } from "./review";

export interface MarkSpot {
  index: number;
  at: Point;
  text: string;
  level: FindingLevel;
}

/** Dónde va cada número, en mm. Sin lugar propio, al medio de la primera pieza que se ve. */
export function markSpots(findings: readonly Finding[], pieces: readonly Piece[]): MarkSpot[] {
  return findings.flatMap((finding, index) => {
    if (!isMarked(finding)) return [];
    let { at } = finding;
    if (!at) {
      const shape = finding.ids
        .map((id) => pieces.find((piece) => piece.id === id)?.shapes.flat())
        .find((points) => points && points.length > 0);
      if (!shape) return [];
      const box = boxOf(shape);
      at = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
    }
    return [{ index, at, text: finding.text, level: finding.level }];
  });
}

/** Cuánto del marco puede ocupar el problema, y hasta dónde se acerca. */
const SHARE = 0.5;
const CLOSEST = 3;

/** El zoom y el punto (como fracción del dibujo) que dejan `box` al medio del marco. */
export function framing(
  view: Drawing["bounds"],
  size: { width: number; height: number },
  box: Box,
): { zoom: number; rx: number; ry: number } {
  const at = (zoom: number) => matrixOf(view, { size, zoom, scroll: { left: 0, top: 0 } });
  const { scale } = at(1);
  const fit = Math.min(
    (size.width * SHARE) / Math.max(1, (box.x1 - box.x0) * scale),
    (size.height * SHARE) / Math.max(1, (box.y1 - box.y0) * scale),
  );
  const zoom = Math.min(CLOSEST, Math.max(1, fit));
  const matrix = at(zoom);
  return {
    zoom,
    rx: (((box.x0 + box.x1) / 2) * matrix.scale + matrix.x) / (size.width * zoom),
    ry: (((box.y0 + box.y1) / 2) * matrix.scale + matrix.y) / (size.height * zoom),
  };
}

const COLOURS: Record<FindingLevel, string> = {
  fix: "bg-redline",
  look: "bg-doubt",
  norm: "bg-doubt",
  missing: "bg-line-strong",
};

/** Más cerca que esto, un número tapa al otro, px. */
const APART_PX = 26;

/** Corre hacia el lado los números que caerían uno sobre otro: tienen que verse y tocarse todos. */
export function spreadMarks(spots: readonly MarkSpot[]): MarkSpot[] {
  const placed: MarkSpot[] = [];
  for (const spot of spots) {
    let { at } = spot;
    const over = (p: Point): boolean =>
      placed.some((other) => Math.hypot(other.at.x - p.x, other.at.y - p.y) < APART_PX - 1);
    while (over(at)) at = { x: at.x + APART_PX, y: at.y };
    placed.push({ ...spot, at });
  }
  return placed;
}

/**
 * Un número sobre cada problema, el mismo de la lista. Tocarlo lo abre ahí. Va dentro del contenedor
 * del lápiz: un trazo o un gesto que parte sobre un número sigue siendo un trazo o un gesto.
 */
export const FindingMarks = memo(function FindingMarks({
  spots,
  picked,
  onPick,
}: {
  /** En px del dibujo completo. */
  spots: readonly MarkSpot[];
  picked: number | null;
  onPick: (index: number) => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {spreadMarks(spots).map(({ index, at, text, level }) => (
        <button
          key={index}
          type="button"
          data-finding={index}
          aria-label={`Aviso ${index + 1}: ${text}`}
          title={text}
          aria-pressed={picked === index}
          onClick={(event) => {
            // Lo de abajo no se toca.
            event.stopPropagation();
            onPick(index);
          }}
          // El círculo es chico para no tapar el dibujo; se toca en un área más grande.
          className={`pointer-events-auto absolute flex size-9 -translate-1/2 items-center justify-center ${
            picked === index ? "z-20" : "z-10"
          }`}
          style={{ left: at.x, top: at.y }}
        >
          <span
            className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold text-on-ink tabular-nums ring-2 ring-white ${COLOURS[level]} ${
              picked === index ? "scale-125" : ""
            }`}
          >
            {index + 1}
          </span>
        </button>
      ))}
    </div>
  );
});
