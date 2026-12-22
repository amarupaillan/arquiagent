import type { Command } from "@arquiagent/plan-contract";
import { type Doc, type Gap, type Hold, holdOf } from "@arquiagent/plan-core";

import { distanceText } from "../format";
import type { Point } from "../geometry";
import { describePiece } from "../pieces";

/** Con el imán, el giro va de a 15 grados; sin él, de a 1. */
const TURN_STEP = 15;

const tidy = (value: number): number => Math.round(value * 100) / 100 || 0;

/**
 * La orden que deja la pieza corrida `by` desde donde se tomó. La mano no da para menos de un milímetro.
 */
export const carriedTo = (hold: Hold, by: Point, magnet: boolean): Command =>
  shifted(hold, { x: Math.round(by.x), y: Math.round(by.y) }, magnet);

const shifted = (hold: Hold, by: Point, magnet: boolean): Command => ({
  verb: "move_to",
  id: hold.id,
  at: { x: tidy(hold.at.x + by.x), y: tidy(hold.at.y + by.y) },
  ...(hold.rotation === undefined ? {} : { rotation: hold.rotation }),
  ...(magnet ? {} : { magnet: false }),
});

/** Solo la parte del movimiento que va por un eje: la de una flecha. */
export function along(by: Point, dir: Point): Point {
  const k = by.x * dir.x + by.y * dir.y;
  return { x: dir.x * k || 0, y: dir.y * k || 0 };
}

/** Grados que giró la mano alrededor del centro de la pieza. Positivo: como el reloj. */
export function turned(center: Point, from: Point, to: Point, magnet: boolean): number {
  const angle = (p: Point): number => Math.atan2(p.y - center.y, p.x - center.x);
  const deg = ((angle(to) - angle(from)) * 180) / Math.PI;
  const step = magnet ? TURN_STEP : 1;
  const near = Math.round(deg / step) * step;
  return ((((near + 180) % 360) + 360) % 360) - 180 || 0;
}

/** Deja la pieza a `mm` exactos de lo que tiene a ese lado. */
export function atGap(doc: Doc, id: string, gap: Gap, mm: number): Command | null {
  const hold = holdOf(doc, id);
  if (!hold) return null;
  const by = gap.mm - mm;
  return shifted(hold, { x: gap.dir.x * by, y: gap.dir.y * by }, false);
}

/** "Distancia al muro", "Distancia a Cocina 4 platos". */
export function gapLabel(doc: Doc, gap: Gap): string {
  const other = describePiece(doc, gap.other);
  if (!other) return "Distancia";
  return other.kind === "wall"
    ? "Distancia al muro"
    : other.kind === "opening"
      ? `Distancia a ${other.name.toLowerCase()}`
      : `Distancia a ${other.name}`;
}

export const gapText = (gap: Gap): string => distanceText(gap.mm);

/**
 * Qué puede tomar cada uno. El dedo también gira la vista: solo toma lo que ya está elegido. Un muro o
 * un vano se tocan sin querer al apuntar a otra cosa: siempre hay que elegirlos primero.
 */
export function mayTake(
  doc: Doc,
  id: string,
  { selected, pointer }: { selected: string | null; pointer: string },
): boolean {
  if (!holdOf(doc, id)) return false;
  if (id === selected) return true;
  const kind = describePiece(doc, id)?.kind;
  return pointer !== "touch" && (kind === "equipment" || kind === "element");
}
