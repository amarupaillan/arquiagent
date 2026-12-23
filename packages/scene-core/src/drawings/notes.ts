import { textWidth } from "@arquiagent/plan-core";

import type { Vec2 } from "../types.ts";
import type { Balloon, Bounds, Dim, Line, Text, Unit } from "./types.ts";
import type { Seen } from "./project.ts";

/** What nobody said is written with this in front. */
export const ABOUT = "≈";
/** Two points closer than this are the same one for a chain of dimensions (mm). */
const SAME = 8;

export interface Stop {
  /** Where it is along the chain. */
  readonly at: number;
  readonly assumed?: boolean;
}

export const lengthText = (mm: number, unit: Unit, assumed = false): string => {
  const round = Math.round(mm);
  const text =
    unit === "mm"
      ? String(round)
      : (round / 1000).toFixed(round % 10 === 0 ? 2 : 3).replace(".", ",");
  return assumed ? `${ABOUT} ${text}` : text;
};

/** In order and without repeats. Between two in the same place, the one that is known stays. */
export function stopsOf(stops: readonly Stop[]): Stop[] {
  const out: Stop[] = [];
  for (const stop of [...stops].sort((p, q) => p.at - q.at)) {
    const last = out.at(-1);
    if (last === undefined || stop.at - last.at > SAME) out.push(stop);
    else if (last.assumed && !stop.assumed) out[out.length - 1] = stop;
  }
  return out;
}

export interface ChainOptions {
  readonly axis: "x" | "y";
  /** The dimension line, on the other axis. */
  readonly line: number;
  /** Where the thing measured ends, on the other axis: the witness lines start there. */
  readonly from: number;
  readonly size: number;
  readonly unit: Unit;
}

/** One dimension after another on the same line. */
export function chain(stops: readonly Stop[], o: ChainOptions): Dim[] {
  const all = stopsOf(stops);
  const point = (along: number, across: number): Vec2 =>
    o.axis === "x" ? { x: along, y: across } : { x: across, y: along };
  // Away from the thing measured: on the other side go the witness lines.
  const out = o.line > o.from ? 1 : -1;
  let row = 0;
  return all.slice(1).map((stop, i): Dim => {
    const before = all[i] as Stop;
    const value = Math.round(stop.at - before.at);
    const assumed = Boolean(stop.assumed ?? false) || Boolean(before.assumed ?? false);
    const shown = lengthText(value, o.unit, assumed);
    const moved = textWidth(shown) * o.size > (stop.at - before.at) * 0.92;
    // A number that does not fit goes further out; two in a row, one beyond the other.
    row = moved ? (row % 2) + 1 : 0;
    const width = textWidth(shown) * o.size;
    // At the ends there is room next to the line.
    const beside =
      moved && all.length > 2 && i === 0
        ? before.at - width / 2 - o.size * 0.5
        : moved && all.length > 2 && i === all.length - 2
          ? stop.at + width / 2 + o.size * 0.5
          : undefined;
    const off = moved ? out * o.size * ((out > 0 ? 1 : 1.7) + 1.1 * (row - 1)) : -o.size * 0.62;
    return {
      a: point(before.at, o.from),
      b: point(stop.at, o.from),
      line_a: point(before.at, o.line),
      line_b: point(stop.at, o.line),
      value,
      assumed,
      text: {
        at:
          beside === undefined
            ? point((before.at + stop.at) / 2, o.line + off)
            : point(beside, o.line - o.size * 0.1),
        size: o.size,
        angle: o.axis === "x" ? 0 : -90,
        moved,
        shown,
      },
    };
  });
}

export interface Level extends Stop {
  /** Height over the floor, as it is written. */
  readonly value: number;
}

/** Heights at one side of the drawing, each on its own line of text even when they are close. */
export function levelMarks(
  levels: readonly Level[],
  o: { readonly x: number; readonly size: number; readonly unit: Unit },
): { marks: [Vec2, Vec2][]; texts: Text[] } {
  const sorted = stopsOf(levels) as Level[];
  const step = o.size * 1.25;
  const rows = sorted.map((l) => l.at);
  // Push down the ones that would overlap, then back up around the middle of each heap.
  for (let i = 1; i < rows.length; i += 1) {
    rows[i] = Math.max(rows[i] as number, (rows[i - 1] as number) + step);
  }
  const over = sorted.map((l, i) => (rows[i] as number) - l.at);
  for (let i = 0; i < rows.length;) {
    let end = i;
    while (end + 1 < rows.length && (rows[end + 1] as number) - (rows[end] as number) < step + 1) {
      end += 1;
    }
    const lift = Math.max(...over.slice(i, end + 1)) / 2;
    const roof = i === 0 ? -Infinity : (rows[i - 1] as number) + step;
    const shift = Math.min(lift, (rows[i] as number) - roof);
    for (let k = i; k <= end; k += 1) rows[k] = (rows[k] as number) - shift;
    i = end + 1;
  }
  const marks: [Vec2, Vec2][] = [];
  const texts = sorted.map((level, i): Text => {
    const y = rows[i] as number;
    const [x1, x2] = [o.x + o.size, o.x + o.size * 2.2];
    marks.push([
      { x: o.x, y: level.at },
      { x: x1, y: level.at },
    ]);
    marks.push([
      { x: x1, y: level.at },
      { x: x2, y },
    ]);
    return {
      at: { x: x2 + o.size * 0.25, y },
      text: `+${lengthText(level.value, o.unit)}`.replace("+", level.assumed ? `${ABOUT} +` : "+"),
      size: o.size,
      align: "left",
    };
  });
  return { marks, texts };
}

export interface Named {
  readonly entity: string;
  readonly box: Bounds;
  readonly text: string;
}

/** Middle of what is seen of a piece, away from the other numbers. Undefined: nothing of it is seen. */
export function spotOf(
  seen: Seen,
  item: Pick<Named, "entity" | "box">,
  taken: readonly Balloon[],
  r: number,
): Vec2 | undefined {
  const { min_x, max_x, min_y, max_y } = item.box;
  const steps = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9, 0.03, 0.97];
  const spots = steps
    .flatMap((s) => steps.map((t) => ({ s, t })))
    .sort((p, q) => Math.hypot(p.s - 0.5, p.t - 0.5) - Math.hypot(q.s - 0.5, q.t - 0.5))
    .map(({ s, t }) => ({ x: min_x + (max_x - min_x) * s, y: min_y + (max_y - min_y) * t }))
    .filter((p) => seen.at(p) === item.entity);
  return (
    spots.find((p) => taken.every((b) => Math.hypot(b.at.x - p.x, b.at.y - p.y) > r * 2.2)) ??
    spots[0]
  );
}

export const balloon = (at: Vec2, text: string, size: number): Balloon => ({
  at,
  text,
  size,
  r: size * (text.length > 2 ? 1.1 : 0.85),
});

/** Leaves the inside of each circle clean, so that the number is read in any program. */
export function clearOf(lines: readonly Line[], balloons: readonly Balloon[]): Line[] {
  return balloons.reduce<Line[]>(
    (all, { at, r }) =>
      all.flatMap((line) => {
        const [dx, dy] = [line.b.x - line.a.x, line.b.y - line.a.y];
        const [fx, fy] = [line.a.x - at.x, line.a.y - at.y];
        const [a, b, c] = [dx * dx + dy * dy, 2 * (fx * dx + fy * dy), fx * fx + fy * fy - r * r];
        const root = b * b - 4 * a * c;
        if (root <= 0 || a === 0) return [line];
        const [s, t] = [(-b - Math.sqrt(root)) / (2 * a), (-b + Math.sqrt(root)) / (2 * a)];
        if (s >= 1 || t <= 0) return [line];
        const point = (k: number): Vec2 => ({ x: line.a.x + dx * k, y: line.a.y + dy * k });
        return [
          ...(s > 0 ? [{ ...line, b: point(s) }] : []),
          ...(t < 1 ? [{ ...line, a: point(t) }] : []),
        ];
      }),
    [...lines],
  );
}

/** Everything that is drawn, with its texts. */
export function boundsOf(
  points: readonly Vec2[],
  notes: {
    readonly dims?: readonly Dim[];
    readonly texts?: readonly Text[];
    readonly balloons?: readonly Balloon[];
  } = {},
): Bounds {
  const all = [...points];
  for (const { line_a, line_b, text } of notes.dims ?? []) {
    const half = (textWidth(text.shown) * text.size) / 2;
    const [w, h] = text.angle === 0 ? [half, text.size * 0.6] : [text.size * 0.6, half];
    all.push(line_a, line_b);
    all.push({ x: text.at.x - w, y: text.at.y - h }, { x: text.at.x + w, y: text.at.y + h });
  }
  for (const { at, text, size, align } of notes.texts ?? []) {
    const w = textWidth(text) * size;
    const x = align === "left" ? at.x : align === "right" ? at.x - w : at.x - w / 2;
    all.push({ x, y: at.y - size * 0.6 }, { x: x + w, y: at.y + size * 0.6 });
  }
  for (const { at, r } of notes.balloons ?? []) {
    all.push({ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y + r });
  }
  let [min_x, min_y, max_x, max_y] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of all) {
    min_x = Math.min(min_x, p.x);
    min_y = Math.min(min_y, p.y);
    max_x = Math.max(max_x, p.x);
    max_y = Math.max(max_y, p.y);
  }
  return { min_x, min_y, max_x, max_y };
}
