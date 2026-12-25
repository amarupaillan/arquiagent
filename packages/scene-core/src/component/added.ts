import type { AxisSpan, PartShape } from "@arquiagent/ops-schema";

import type { SimpleShape, Vec3 } from "../types.ts";
import { AXES, type Axis, type Bounds, type Range, span } from "./shape.ts";

/** Where a span falls between two edges of the piece. Without a size it reaches the other edge. */
export function spanOn({ at, gap = 0, size }: AxisSpan, edges: Range): Range {
  const [low, high] = edges;
  const whole = high - low;
  if (at === "start") {
    const length = size ?? Math.max(1, whole - gap);
    return [low + gap, low + gap + length];
  }
  if (at === "end") {
    const length = size ?? Math.max(1, whole - gap);
    return [high - gap - length, high - gap];
  }
  const length = size ?? whole;
  if (at === "before") return [low - gap - length, low - gap];
  if (at === "after") return [high + gap, high + gap + length];
  const middle = (low + high) / 2 + gap;
  return [middle - length / 2, middle + length / 2];
}

/**
 * Several equal ones. Inside the piece they share its length, with the margin of the first one at
 * both ends; outside, each one goes after the other with the same gap.
 */
function repeated(one: AxisSpan, edges: Range, count: number): Range[] {
  const { at, gap = 0 } = one;
  const each = Array.from({ length: count }, (_, i) => i);
  if (at === "before" || at === "after") {
    const first = spanOn(one, edges);
    const step = (at === "after" ? 1 : -1) * Math.max(span(first), span(first) + gap);
    return each.map((i): Range => [first[0] + i * step, first[1] + i * step]);
  }
  const whole = span(edges);
  const margin = at === "center" ? 0 : Math.min(Math.max(0, gap), 0.4 * whole);
  const room = whole - 2 * margin;
  const size = Math.min(one.size ?? (0.5 * room) / count, room / count);
  if (at === "center") {
    const cell = room / count;
    return each.map((i): Range => {
      const middle = edges[0] + (i + 0.5) * cell + gap;
      return [middle - size / 2, middle + size / 2];
    });
  }
  const step = (room - size) / (count - 1);
  return each.map((i): Range => {
    const start = edges[0] + margin + i * step;
    return [start, start + size];
  });
}

/** One after the other with the same clear space, away from the edge the first one is measured from. */
function spaced({ at }: AxisSpan, first: Range, gap: number, count: number): Range[] {
  const step = (at === "end" || at === "before" ? -1 : 1) * (span(first) + gap);
  return Array.from({ length: count }, (_, i): Range => [first[0] + i * step, first[1] + i * step]);
}

/** The shapes of a part that the generator does not bring, in the frame of the piece. */
export function addedShapes(shape: PartShape, frame: Bounds, count?: number): SimpleShape[] {
  const one = Object.fromEntries(
    AXES.map((axis) => [axis, spanOn(shape[axis], frame[axis])]),
  ) as Record<Axis, Range>;
  const along = shape.repeat?.along ?? "x";
  const times = count ?? shape.repeat?.count ?? 1;
  if (times < 1) return [];
  const gap = shape.repeat?.gap;
  const places =
    times === 1
      ? [one[along]]
      : gap === undefined
        ? repeated(shape[along], frame[along], times)
        : spaced(shape[along], one[along], gap, times);
  // Before the repetition, so that the copies run the same way as a single one.
  const run = shape.axis ?? AXES.reduce((a, b) => (span(one[b]) > span(one[a]) ? b : a));
  return places.map((place) => {
    const box = { ...one, [along]: place };
    return shape.kind === "tube" ? tube(box, run) : prism(box);
  });
}

export function prism({ x, y, z }: Bounds): SimpleShape {
  const footprint = [
    { x: x[0], y: y[0] },
    { x: x[1], y: y[0] },
    { x: x[1], y: y[1] },
    { x: x[0], y: y[1] },
  ];
  return {
    kind: "prism",
    footprint,
    edge_faces: footprint.map(() => "side" as const),
    z0: z[0],
    z1: z[1],
  };
}

/** As thick as the smaller of its two other sizes. */
function tube(box: Bounds, axis: Axis): SimpleShape {
  const r = Math.min(...AXES.filter((a) => a !== axis).map((a) => span(box[a]))) / 2;
  const middle = (a: Axis): number => (box[a][0] + box[a][1]) / 2;
  const centre: Vec3 = { x: middle("x"), y: middle("y"), z: middle("z") };
  return {
    kind: "tube",
    from: { ...centre, [axis]: box[axis][0] },
    to: { ...centre, [axis]: box[axis][1] },
    r0: r,
    r1: r,
  };
}
