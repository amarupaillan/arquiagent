/**
 * One piece seen square from the front, the left side or the top, as flat shapes in mm: what the
 * component designer draws and what the pencil touches. `u` runs right and `v` down.
 */
import type { PlanDoc } from "@arquiagent/plan-contract";

import type { Box } from "./component/edit.ts";
import { boundsOf, simpleShapes } from "./component/shape.ts";
import { drawEquipment } from "./equipment.ts";

export type PieceViewName = "front" | "side" | "top";

export type ViewShape =
  | {
      readonly part: string;
      readonly u: number;
      readonly v: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly part: string; readonly cu: number; readonly cv: number; readonly r: number };

export interface PieceView {
  /** From the farthest to the nearest: drawn in this order, the last one is on top. */
  readonly shapes: readonly ViewShape[];
  readonly box: { readonly u: number; readonly v: number; readonly w: number; readonly h: number };
}

/** `undefined`: there is no such equipment. */
export function pieceView(plan: PlanDoc, id: string, view: PieceViewName): PieceView | undefined {
  const equipment = Object.hasOwn(plan.equipment, id) ? plan.equipment[id] : undefined;
  if (equipment === undefined) return undefined;
  const found: { shape: ViewShape; near: number }[] = [];
  const { made, frame } = drawEquipment(equipment);
  for (const part of made.parts) {
    if (part.hidden) continue;
    for (const solid of part.solids) {
      for (const simple of simpleShapes(solid.shape)) {
        const { x, y, z } = boundsOf([simple]);
        // Seen from the front, +y is nearer; from the left side, -x; from above, +z.
        const [across, down, near] =
          view === "front"
            ? [x, [-z[1], -z[0]] as const, y[1]]
            : view === "side"
              ? [y, [-z[1], -z[0]] as const, -x[0]]
              : [x, y, z[1]];
        const round =
          simple.kind === "tube" &&
          Math.abs(
            simple.to[view === "front" ? "y" : view === "side" ? "x" : "z"] -
              simple.from[view === "front" ? "y" : view === "side" ? "x" : "z"],
          ) > 0.5;
        const shape: ViewShape = round
          ? {
              part: part.id,
              cu: (across[0] + across[1]) / 2,
              cv: (down[0] + down[1]) / 2,
              r: Math.max(across[1] - across[0], down[1] - down[0]) / 2,
            }
          : {
              part: part.id,
              u: across[0],
              v: down[0],
              w: across[1] - across[0],
              h: down[1] - down[0],
            };
        found.push({ shape, near });
      }
    }
  }
  const shapes = found.sort((a, b) => a.near - b.near).map(({ shape }) => shape);
  // With nothing drawn yet, the view still has the size of the piece.
  const boxes = shapes.length > 0 ? shapes.map(boxOf) : [rectOf(frame, view)];
  const left = Math.min(0, ...boxes.map((b) => b.u));
  const top = Math.min(0, ...boxes.map((b) => b.v));
  return {
    shapes,
    box: {
      u: left,
      v: top,
      w: Math.max(0, ...boxes.map((b) => b.u + b.w)) - left,
      h: Math.max(0, ...boxes.map((b) => b.v + b.h)) - top,
    },
  };
}

const boxOf = (s: ViewShape): { u: number; v: number; w: number; h: number } =>
  "r" in s ? { u: s.cu - s.r, v: s.cv - s.r, w: 2 * s.r, h: 2 * s.r } : s;

/**
 * The part under the pencil: the nearest one that has the point, and if none does, the closest one
 * within `reach` mm. A shelf is a few pixels thick and has to be touched all the same.
 */
export function partAt(
  { shapes }: PieceView,
  u: number,
  v: number,
  reach: number,
): string | undefined {
  let close: { part: string; far: number } | undefined;
  for (let i = shapes.length - 1; i >= 0; i--) {
    const shape = shapes[i] as ViewShape;
    const box = boxOf(shape);
    const far =
      "r" in shape
        ? Math.max(0, Math.hypot(u - shape.cu, v - shape.cv) - shape.r)
        : Math.hypot(
            Math.max(box.u - u, 0, u - box.u - box.w),
            Math.max(box.v - v, 0, v - box.v - box.h),
          );
    if (far === 0) return shape.part;
    if (far <= reach && (close === undefined || far < close.far)) {
      close = { part: shape.part, far };
    }
  }
  return close?.part;
}

export interface Rect {
  readonly u: number;
  readonly v: number;
  readonly w: number;
  readonly h: number;
}

/** What a part covers in a view. */
export function partRect({ shapes }: PieceView, part: string): Rect | undefined {
  const boxes = shapes.filter((s) => s.part === part).map(boxOf);
  if (boxes.length === 0) return undefined;
  const u = Math.min(...boxes.map((b) => b.u));
  const v = Math.min(...boxes.map((b) => b.v));
  return {
    u,
    v,
    w: Math.max(...boxes.map((b) => b.u + b.w)) - u,
    h: Math.max(...boxes.map((b) => b.v + b.h)) - v,
  };
}

/** What a box of the piece covers in a view: the inverse of `inView`. */
export function rectOf({ x, y, z }: Box, view: PieceViewName): Rect {
  const [u, v] = view === "top" ? [x, y] : [view === "front" ? x : y, [-z[1], -z[0]] as const];
  return { u: u[0], v: v[0], w: u[1] - u[0], h: v[1] - v[0] };
}

/** A box of the piece with the two sides seen in the view taken from the rectangle. */
export function inView(box: Box, view: PieceViewName, { u, v, w, h }: Rect): Box {
  const down = view === "top" ? ([v, v + h] as const) : ([-(v + h), -v] as const);
  if (view === "front") return { ...box, x: [u, u + w], z: down };
  if (view === "side") return { ...box, y: [u, u + w], z: down };
  return { ...box, x: [u, u + w], y: down };
}

/** Which sides of the rectangle the hand is taking: all four move it, one stretches it. */
export type Grab = "move" | "left" | "right" | "top" | "bottom";

const STEP = 5;
const MIN_SIDE = 5;

/**
 * The rectangle after dragging it by (du, dv): the side that comes within `reach` of an edge of
 * another part sticks to it; if none does, it goes in steps of 5 mm.
 */
export function dragged(
  view: PieceView,
  part: string,
  from: Rect,
  grab: Grab,
  du: number,
  dv: number,
  reach: number,
): Rect {
  const others = view.shapes.filter((s) => s.part !== part).map(boxOf);
  const along = (edges: readonly number[], sides: readonly number[], by: number): number => {
    let best: number | undefined;
    for (const side of sides) {
      for (const edge of edges) {
        const off = edge - side;
        if (
          Math.abs(off - by) <= reach &&
          (best === undefined || Math.abs(off - by) < Math.abs(best - by))
        ) {
          best = off;
        }
      }
    }
    return best ?? Math.round(by / STEP) * STEP;
  };
  const us = others.flatMap((b) => [b.u, b.u + b.w]);
  const vs = others.flatMap((b) => [b.v, b.v + b.h]);
  if (grab === "move") {
    return {
      ...from,
      u: from.u + along(us, [from.u, from.u + from.w], du),
      v: from.v + along(vs, [from.v, from.v + from.h], dv),
    };
  }
  let { u, v, w, h } = from;
  if (grab === "left") {
    const by = Math.min(along(us, [u], du), w - MIN_SIDE);
    [u, w] = [u + by, w - by];
  } else if (grab === "right") {
    w = Math.max(MIN_SIDE, w + along(us, [u + w], du));
  } else if (grab === "top") {
    const by = Math.min(along(vs, [v], dv), h - MIN_SIDE);
    [v, h] = [v + by, h - by];
  } else {
    h = Math.max(MIN_SIDE, h + along(vs, [v + h], dv));
  }
  return { u, v, w, h };
}
