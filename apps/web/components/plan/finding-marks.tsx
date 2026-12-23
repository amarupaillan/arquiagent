import type { Drawing } from "@arquiagent/plan-core";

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

/** Más cerca que esto, en px, un número tapa al otro. */
const APART = 28;

/** Dos avisos sobre la misma pieza quedan uno al lado del otro, en vez de tapados. */
export function spread(spots: readonly MarkSpot[]): MarkSpot[] {
  const placed: MarkSpot[] = [];
  for (const spot of spots) {
    let { at } = spot;
    const covers = (other: MarkSpot): boolean =>
      Math.hypot(other.at.x - at.x, other.at.y - at.y) < APART;
    for (let near = placed.find(covers); near; near = placed.find(covers)) {
      at = { x: near.at.x + APART, y: at.y };
    }
    placed.push({ ...spot, at });
  }
  return placed;
}

const COLOURS: Record<FindingLevel, string> = {
  fix: "bg-redline",
  look: "bg-doubt",
  norm: "bg-doubt",
  missing: "bg-line-strong",
};

/** Un número sobre cada problema, el mismo de la lista. Tocarlo lo abre ahí. */
export function FindingMarks({
  spots,
  frame,
  picked,
  onPick,
}: {
  /** En px del marco. */
  spots: readonly MarkSpot[];
  frame: { width: number; height: number };
  picked: number | null;
  onPick: (index: number) => void;
}) {
  const seen = spread(spots).filter(
    ({ at }) => at.x >= 0 && at.y >= 0 && at.x <= frame.width && at.y <= frame.height,
  );
  return seen.map(({ index, at, text, level }) => (
    <button
      key={index}
      type="button"
      aria-label={`Aviso ${index + 1}: ${text}`}
      title={text}
      aria-pressed={picked === index}
      onClick={() => onPick(index)}
      // El círculo es chico para no tapar el dibujo; se toca en un área más grande.
      className={`absolute flex size-9 -translate-1/2 items-center justify-center ${
        picked === index ? "z-20" : "z-10"
      }`}
      style={{ left: at.x, top: at.y }}
    >
      <span
        className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold text-white tabular-nums ring-2 ring-white ${COLOURS[level]} ${
          picked === index ? "scale-125" : ""
        }`}
      >
        {index + 1}
      </span>
    </button>
  ));
}
