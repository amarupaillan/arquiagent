import { type Doc, type Drawing } from "@arquiagent/plan-core";

import { centerOf, type Point } from "./geometry";
import { piecesOf } from "./pieces";

/** Dónde estaba una pieza que la propuesta cambia. */
export interface Trace {
  id: string;
  was: Point[][];
  /** Si solo se corrió: desde y hasta dónde, y cuánto. null: cambió de forma o de giro. */
  moved: {
    from: Point;
    to: Point;
    mm: number;
    /** Borde de abajo, donde quedó. */ bottom: number;
  } | null;
}

const SAME_MM = 1;

export function tracesOf(
  before: { doc: Doc; drawing: Drawing },
  after: { doc: Doc; drawing: Drawing },
  changed: readonly string[],
): Trace[] {
  const now = new Map(piecesOf(after.doc, after.drawing).map((piece) => [piece.id, piece]));
  const ids = new Set(changed);
  return piecesOf(before.doc, before.drawing).flatMap((old): Trace[] => {
    const current = now.get(old.id);
    if (!ids.has(old.id) || !current || old.kind === "space") return [];
    const a = old.shapes.flat();
    const b = current.shapes.flat();
    const shift = shiftOf(a, b);
    if (shift !== null && Math.hypot(shift.x, shift.y) < SAME_MM) return [];
    return [
      {
        id: old.id,
        was: old.shapes,
        moved:
          shift === null
            ? null
            : {
                from: centerOf(a),
                to: centerOf(b),
                mm: Math.hypot(shift.x, shift.y),
                bottom: Math.max(...b.map((p) => p.y)),
              },
      },
    ];
  });
}

/** Cuánto se corrió una figura completa. null: no es la misma figura corrida. */
function shiftOf(before: readonly Point[], after: readonly Point[]): Point | null {
  const [a, b] = [before[0], after[0]];
  if (!a || !b || before.length !== after.length) return null;
  const shift = { x: b.x - a.x, y: b.y - a.y };
  const rigid = before.every((p, index) => {
    const q = after[index] as Point;
    return Math.hypot(q.x - p.x - shift.x, q.y - p.y - shift.y) < SAME_MM;
  });
  return rigid ? shift : null;
}
