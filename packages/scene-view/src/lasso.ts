import type { Hit } from "@arquiagent/plan-contract";

/** A place of the container, in CSS pixels. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** What a loop drawn over the model goes around. */
export interface Enclosed {
  readonly ids: readonly string[];
  /** With one thing, a place of it. With its part, if the loop was smaller than the thing. */
  readonly hit?: Hit;
}

export interface Candidate {
  readonly id: string;
  readonly type: string;
  /** How much of its outline on the screen is inside the loop, from 0 to 1. */
  readonly inside: number;
  /** How many of the places looked at inside the loop show it. Hidden behind another: 0. */
  readonly seen: number;
}

/** Pieces first, then what goes in the walls, and the walls themselves only when nothing else is. */
const LAYERS: readonly (readonly string[])[] = [["opening"], ["soffit", "wall"]];
const BACKGROUND = new Set(["floor", "ceiling", "wall", "opening", "soffit"]);
const ENOUGH = 0.6;
const WHOLE_WALL = 0.85;

/** What was gone around entirely, or nearly. What cannot be seen was not chosen. */
export function goneAround(all: readonly Candidate[]): string[] {
  const around = all.filter(
    (c) => c.seen > 0 && c.inside >= (c.type === "wall" ? WHOLE_WALL : ENOUGH),
  );
  const pieces = around.filter((c) => !BACKGROUND.has(c.type));
  const layers = [pieces, ...LAYERS.map((types) => around.filter((c) => types.includes(c.type)))];
  return (layers.find((layer) => layer.length > 0) ?? []).map((c) => c.id);
}

/** A loop smaller than what it is on: the thing most of it shows. The background needs nearly all. */
export function mostlyOn(all: readonly Candidate[], places: number): Candidate | undefined {
  const [pieces, rest] = [
    all.filter((c) => !BACKGROUND.has(c.type)),
    all.filter((c) => BACKGROUND.has(c.type)),
  ].map((list) => list.toSorted((a, b) => b.seen - a.seen));
  const piece = pieces?.[0];
  if (piece && piece.seen >= places * 0.3) return piece;
  const back = rest?.[0];
  return back && back.seen >= places * 0.6 ? back : undefined;
}

/** Places to look at inside the loop: a grid, and always at least its middle. */
export function placesIn(loop: readonly Spot[], across = 11): Spot[] {
  const xs = loop.map((p) => p.x);
  const ys = loop.map((p) => p.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const places: Spot[] = [];
  for (let i = 0; i < across; i += 1) {
    for (let j = 0; j < across; j += 1) {
      const at = { x: x0 + (w * (i + 0.5)) / across, y: y0 + (h * (j + 0.5)) / across };
      if (within(at, loop)) places.push(at);
    }
  }
  return places;
}

export function within(p: Spot, loop: readonly Spot[]): boolean {
  let inside = false;
  loop.forEach((a, i) => {
    const b = loop[(i + loop.length - 1) % loop.length] as Spot;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  });
  return inside;
}

const turn = (a: Spot, b: Spot, c: Spot): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** The outline of some places, without the ones inside. */
export function hullOf(points: readonly Spot[]): Spot[] {
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: readonly Spot[]): Spot[] => {
    const out: Spot[] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out.at(-2) as Spot, out.at(-1) as Spot, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

const areaOf = (shape: readonly Spot[]): number =>
  Math.abs(
    shape.reduce((sum, p, i) => {
      const q = shape[(i + 1) % shape.length] as Spot;
      return sum + p.x * q.y - q.x * p.y;
    }, 0),
  ) / 2;

/** How much of an outline (from `hullOf`) is inside the loop, from 0 to 1. The loop may bend inwards. */
export function insideShare(outline: readonly Spot[], loop: readonly Spot[]): number {
  const whole = areaOf(outline);
  if (whole < 1) return 0;
  let cut: Spot[] = [...loop];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] as Spot;
    const from = cut;
    cut = from.flatMap((p, k) => {
      const q = from[(k + 1) % from.length] as Spot;
      const [s, t] = [turn(a, b, p), turn(a, b, q)];
      const kept = s >= 0 ? [p] : [];
      if (s >= 0 === t >= 0) return kept;
      const at = s / (s - t);
      return [...kept, { x: p.x + (q.x - p.x) * at, y: p.y + (q.y - p.y) * at }];
    });
  });
  return Math.min(1, areaOf(cut) / whole);
}
