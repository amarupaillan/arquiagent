import type { Surface } from "@arquiagent/ops-schema";

import type { Shape, SimpleShape, Vec2 } from "../types.ts";
import { AXES, type Axis, boundsOf, type Bounds, type Range, span } from "./shape.ts";

/**
 * How a flat part is built. Rods and strips are square and never share volume: they only touch, so
 * the volume of the part is the sum of its pieces.
 */

/** A box of the piece, maybe leaning: `of` grows with the other one of y and z. */
export interface Panel {
  readonly box: Bounds;
  readonly lean?: { readonly of: "y" | "z"; readonly slope: number };
}

/** Usual distance between rods and their thickness, mm. */
export const USUAL = { pitch: 25, rod: 4, bar: 8, hook: 4, rail: 2, hanger: 100 } as const;
/** More pieces than these in one part would make the model slow. */
export const MAX_PIECES = 300;

const NEAR = 1e-6;
const same = (a: number, b: number): boolean => Math.abs(a - b) < NEAR;

/** A straight or a leaning box; undefined for any other shape. */
export function panelOf(shape: Shape): Panel | undefined {
  if (shape.kind === "prism") {
    if (shape.footprint.length !== 4 || shape.top || shape.bottom || shape.bevel || shape.cuts) {
      return undefined;
    }
    const box = boundsOf([shape]);
    const corner = (p: Vec2): boolean =>
      box.x.some((x) => same(x, p.x)) && box.y.some((y) => same(y, p.y));
    return shape.footprint.every(corner) ? { box } : undefined;
  }
  if (shape.kind !== "extrusion" || shape.section.length !== 4) return undefined;
  const points = shape.section.map((p) => ({ y: p.s + shape.from.y, z: p.z }));
  const x: Range = [shape.from.x, shape.to.x];
  for (const [of, along] of [
    ["z", "y"],
    ["y", "z"],
  ] as const) {
    const ends = points.map((p) => p[along]);
    const [a, b] = [Math.min(...ends), Math.max(...ends)];
    const edge = (at: number): number[] =>
      points
        .filter((p) => same(p[along], at))
        .map((p) => p[of])
        .sort((p, q) => p - q);
    const [first, last] = [edge(a), edge(b)];
    const [p0, p1] = first;
    const [q0, q1] = last;
    if (first.length !== 2 || last.length !== 2) continue;
    if (p0 === undefined || p1 === undefined || q0 === undefined || q1 === undefined) continue;
    if (!same(p1 - p0, q1 - q0)) continue;
    const box: Bounds = of === "z" ? { x, y: [a, b], z: [p0, p1] } : { x, y: [p0, p1], z: [a, b] };
    return { box, lean: { of, slope: (q0 - p0) / (b - a) } };
  }
  return undefined;
}

/** Its thickness and its two sides, in x, y, z order. */
function axesOf({ box }: Panel): { n: Axis; u: Axis; v: Axis } {
  const n = AXES.reduce((a, b) => (span(box[b]) < span(box[a]) - NEAR ? b : a));
  const [u, v] = AXES.filter((axis) => axis !== n) as [Axis, Axis];
  return { n, u, v };
}

/** A sheet and not a block or a stick: it can be made of rods. */
export function isSheet(panel: Panel): boolean {
  const { n, u, v } = axesOf(panel);
  if (panel.lean !== undefined && panel.lean.of !== n) return false;
  return span(panel.box[n]) <= 0.5 * Math.min(span(panel.box[u]), span(panel.box[v]));
}

export function faceArea(panel: Panel): number {
  const { u, v } = axesOf(panel);
  return span(panel.box[u]) * span(panel.box[v]);
}

type Put = (u: Range, v: Range, n: Range) => void;

function board(panel: Panel): { put: Put; made: SimpleShape[]; u: Axis; v: Axis; n: Axis } {
  const { n, u, v } = axesOf(panel);
  const made: SimpleShape[] = [];
  const put: Put = (ru, rv, rn) => {
    const ranges = { [u]: ru, [v]: rv, [n]: rn } as Record<Axis, Range>;
    // What has no size is not a piece: a narrow part may leave no room for all of them.
    if (AXES.some((axis) => span(ranges[axis]) < 1e-3)) return;
    made.push(boxShape(ranges, panel));
  };
  return { put, made, u, v, n };
}

function boxShape({ x, y, z }: Bounds, { box, lean }: Panel): SimpleShape {
  if (lean === undefined) {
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
  const at = (s: number, h: number): { s: number; z: number } =>
    lean.of === "z"
      ? { s, z: h + lean.slope * (s - box.y[0]) }
      : { s: s + lean.slope * (h - box.z[0]), z: h };
  return {
    kind: "extrusion",
    section: [at(y[0], z[0]), at(y[1], z[0]), at(y[1], z[1]), at(y[0], z[1])],
    from: { x: x[0], y: 0, z: 0 },
    to: { x: x[1], y: 0, z: 0 },
  };
}

export interface Filled {
  readonly shapes: readonly SimpleShape[];
  /** What it was drawn with, when that is not what was asked for. */
  readonly pitch?: number;
  readonly bar?: number;
  /** Not even one hole fits: it is still the sheet. */
  readonly plain?: true;
}

/** Centres of the rods that go in a length, at their real distance and with the rest at both ends. */
function centres([a, b]: Range, pitch: number): number[] {
  const n = Math.floor((b - a) / pitch + NEAR);
  return Array.from({ length: n }, (_, i) => (a + b) / 2 + (i - (n - 1) / 2) * pitch);
}

const around = (centre: number, size: number): Range => [centre - size / 2, centre + size / 2];

/** Four strips along the edges, as thick as the sheet. What is left inside. */
function rim(put: Put, U: Range, V: Range, N: Range, fu: number, fv: number): [Range, Range] {
  const inner: [Range, Range] = [
    [U[0] + fu, U[1] - fu],
    [V[0] + fv, V[1] - fv],
  ];
  put(U, [V[0], inner[1][0]], N);
  put(U, [inner[1][1], V[1]], N);
  put([U[0], inner[0][0]], inner[1], N);
  put([inner[0][1], U[1]], inner[1], N);
  return inner;
}

/** The same sheet with holes, or without the sheet. The space it takes does not change. */
export function fill(panel: Panel, surface: Surface, most = MAX_PIECES): Filled {
  const { put, made, u, v, n } = board(panel);
  const [U, V, N] = [panel.box[u], panel.box[v], panel.box[n]];
  const [w, l, thick] = [span(U), span(V), span(N)];
  const small = Math.min(w, l);
  if (surface.kind === "solid") return { shapes: [boxShape(panel.box, panel)] };

  if (surface.kind === "frame") {
    const asked = surface.bar ?? Math.min(30, 0.12 * small);
    const f = Math.min(asked, 0.45 * small);
    rim(put, U, V, N, f, f);
    return { shapes: made, ...(f < asked ? { bar: f } : {}) };
  }

  if (surface.kind === "rails") {
    // An L on each side: the tray slides on the lower leg.
    const t = Math.min(surface.bar ?? USUAL.rail, thick / 2, 0.1 * w);
    const ledge = Math.min(25, 0.15 * w);
    put([U[0], U[0] + t], V, N);
    put([U[0] + t, U[0] + t + ledge], V, [N[0], N[0] + t]);
    put([U[1] - t, U[1]], V, N);
    put([U[1] - t - ledge, U[1] - t], V, [N[0], N[0] + t]);
    return { shapes: made };
  }

  if (surface.kind === "hooks") {
    const t = Math.min(surface.bar ?? USUAL.hook, thick / 2, 0.1 * w);
    if (n === "z") {
      const wide = Math.min(20, 0.2 * l);
      const arm = Math.min(35, 0.2 * w);
      for (const y of [
        [V[0], V[0] + wide],
        [V[1] - wide, V[1]],
      ] as const) {
        put([U[0], U[0] + t], y, N);
        put([U[0] + t, U[0] + t + arm], y, [N[0], N[0] + t]);
        put([U[1] - t, U[1]], y, N);
        put([U[1] - t - arm, U[1] - t], y, [N[0], N[0] + t]);
      }
      return { shapes: made };
    }
    // Standing: a frame, and the hooks hang from its upper edge.
    const f = Math.min(12, 0.12 * small);
    const [inU, inV] = rim(put, U, V, N, f, f);
    const pitch = opened(surface.pitch ?? USUAL.hanger, (p) => 4 + 2 * (span(inU) / p), most);
    const drop = Math.min(50, 0.6 * span(inV));
    const wide = Math.min(t, 0.5 * pitch);
    for (const c of centres(inU, pitch)) {
      put(around(c, wide), [inV[1] - drop, inV[1]], [N[0], N[0] + t]);
      put(around(c, wide), [inV[1] - drop, inV[1] - drop + t], [N[0] + t, N[1]]);
    }
    return { shapes: made, ...(surface.pitch && pitch > surface.pitch ? { pitch } : {}) };
  }

  const asked = surface.pitch ?? USUAL.pitch;
  const f = Math.min(10, 0.08 * small);

  if (surface.kind === "bars") {
    const along =
      surface.run === undefined
        ? undefined
        : ({ width: "x", depth: "y", height: "z" } as const)[surface.run];
    // By default, the way that needs the shortest bars; standing up, on end.
    const run = along === u || along === v ? along : n === "z" ? (w < l ? u : v) : v;
    const [inU, inV] = rim(put, U, V, N, f, f);
    const across = run === u ? inV : inU;
    const pitch = opened(asked, (p) => 4 + span(across) / p, most);
    const wide = surface.bar ?? USUAL.bar;
    const bar = Math.min(wide, 0.8 * pitch);
    const height: Range = [N[1] - Math.min(bar, thick), N[1]];
    for (const c of centres(across, pitch)) {
      if (run === u) put(inU, around(c, bar), height);
      else put(around(c, bar), inV, height);
    }
    return told(made, asked, pitch, surface.bar, bar);
  }

  if (surface.kind === "grid") {
    const [inU, inV] = rim(put, U, V, N, f, f);
    const pitch = opened(asked, (p) => 4 + (span(inU) + span(inV)) / p, most);
    const bar = Math.min(surface.bar ?? USUAL.rod, 0.8 * pitch);
    // One layer of rods lies on the other, as they are welded.
    const layer = Math.min(bar, thick / 2);
    for (const c of centres(inV, pitch)) {
      put(inU, around(c, bar), [N[1] - 2 * layer, N[1] - layer]);
    }
    for (const c of centres(inU, pitch)) put(around(c, bar), inV, [N[1] - layer, N[1]]);
    return told(made, asked, pitch, surface.bar, bar);
  }

  // Perforated: strips both ways in two thin layers leave real holes with a piece per strip, and
  // not one per hole.
  const pitch = opened(asked, (p) => 4 + (w + l) / p, most);
  const hole = Math.min(surface.bar ?? pitch / 2, 0.9 * pitch);
  const web = pitch - hole;
  const margin = (length: number): number => Math.max(web / 2, Math.min(8, 0.05 * length));
  const holes = (length: number): number =>
    Math.max(0, Math.floor((length - 2 * margin(length) + web) / pitch + NEAR));
  const [mu, mv] = [holes(w), holes(l)];
  if (mu === 0 || mv === 0) {
    return { shapes: [boxShape(panel.box, panel)], plain: true };
  }
  const [inU, inV] = rim(
    put,
    U,
    V,
    N,
    (w - mu * pitch + web) / 2,
    (l - mv * pitch + web) / 2,
  );
  const layer = Math.min(1.5, thick / 2);
  const strip = (from: number, i: number): Range => [
    from + i * pitch + hole,
    from + (i + 1) * pitch,
  ];
  for (let i = 0; i + 1 < mv; i += 1) {
    put(inU, strip(inV[0], i), [N[1] - 2 * layer, N[1] - layer]);
  }
  for (let i = 0; i + 1 < mu; i += 1) put(strip(inU[0], i), inV, [N[1] - layer, N[1]]);
  return told(made, asked, pitch, surface.bar, hole);
}

/** The distance asked for, or the first round one that keeps the part under `most` pieces. */
function opened(pitch: number, pieces: (pitch: number) => number, most: number): number {
  let out = pitch;
  while (pieces(out) > most) out = (Math.floor(out / 5) + 1) * 5;
  return out;
}

const told = (
  shapes: readonly SimpleShape[],
  pitch: number,
  drawnPitch: number,
  bar: number | undefined,
  drawnBar: number,
): Filled => ({
  shapes,
  ...(drawnPitch > pitch ? { pitch: drawnPitch } : {}),
  ...(bar !== undefined && drawnBar < bar ? { bar: drawnBar } : {}),
});

/** The sheet around a hole that goes through it, or undefined when they do not meet or none is left. */
export function withHole(panel: Panel, hole: Bounds): readonly SimpleShape[] | undefined {
  if (panel.lean !== undefined) return undefined;
  const { box } = panel;
  const meet = (axis: Axis): Range => [
    Math.max(box[axis][0], hole[axis][0]),
    Math.min(box[axis][1], hole[axis][1]),
  ];
  if (AXES.some((axis) => span(meet(axis)) < 1e-3)) return undefined;
  const { put, made, u, v, n } = board(panel);
  const [U, V, N, A, B] = [box[u], box[v], box[n], meet(u), meet(v)];
  put(U, [V[0], B[0]], N);
  put(U, [B[1], V[1]], N);
  put([U[0], A[0]], B, N);
  put([A[1], U[1]], B, N);
  return made.length > 0 ? made : undefined;
}
