/**
 * What the pencil does to one part in the designer (move, stretch, copy, take out), said as the same
 * changes the sheet and the assistant use. Boxes are in the frame of the piece, mm.
 */
import { type AxisSpan, type PartChange, type PartShape, partSpec } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { changeComponent, partName } from "@arquiagent/plan-core";

import { drawEquipment } from "../equipment.ts";
import { addedShapes } from "./added.ts";
import type { Made } from "./apply.ts";
import { AXES, type Axis, type Bounds, boundsOf, type Range, span, simpleShapes } from "./shape.ts";

export type Box = Bounds;

const SIZE_KEY = { x: "w", y: "d", z: "h" } as const;
const round = (mm: number): number => Math.round(mm * 10) / 10 + 0;

function drawn(plan: PlanDoc, id: string) {
  const piece = Object.hasOwn(plan.equipment, id) ? plan.equipment[id] : undefined;
  if (piece === undefined) return undefined;
  return { piece, ...drawEquipment(piece) };
}

/** `undefined`: the piece does not draw that part. */
export function partBox(plan: PlanDoc, id: string, part: string): Box | undefined {
  const solids = drawn(plan, id)?.made.parts.find((p) => p.id === part && !p.hidden)?.solids;
  return solids?.length ? boundsOf(solids.map((s) => s.shape)) : undefined;
}

/**
 * Where a span sits, written from the edges of the piece: it stays flush with the one it is nearer
 * to, or in the middle, when the piece changes size.
 */
function spanFrom([low, high]: Range, [first, last]: Range): AxisSpan {
  const size = Math.max(1, round(high - low));
  const [before, after] = [round(low - first), round(last - high)];
  if (Math.abs(before - after) < 1) {
    return Math.abs(before) < 1 ? { at: "center" } : { at: "center", size };
  }
  return Math.abs(before) <= Math.abs(after)
    ? { at: "start", gap: before, size }
    : { at: "end", gap: after, size };
}

/** The plan as it stays once the change is kept. */
function changed(plan: PlanDoc, id: string, change: PartChange): PlanDoc {
  const piece = plan.equipment[id];
  if (!piece) return plan;
  const { component: before, ...bare } = piece;
  const component = changeComponent(before, [change]);
  const next = component ? { ...bare, component } : bare;
  return { ...plan, equipment: { ...plan.equipment, [id]: next } };
}

/** Where the part really ends up if it is asked to fill `target`: the drawing shows this. */
export function fitted(plan: PlanDoc, id: string, part: string, target: Box): Box | undefined {
  const change = fitPart(plan, id, part, target);
  return partBox(change ? changed(plan, id, change) : plan, id, part);
}

const spansOf = (box: Box, frame: Box) => ({
  x: spanFrom(box.x, frame.x),
  y: spanFrom(box.y, frame.y),
  z: spanFrom(box.z, frame.z),
});

/**
 * Of several repeated ones, the hand takes them all, but what is written is the first: it goes where
 * the group went and, across the repetition, gets the new size.
 */
function oneOf(made: Made, part: string, all: Box, target: Box): Box {
  const solid = made.parts.find((p) => p.id === part)?.solids[0];
  const first = solid && simpleShapes(solid.shape)[0];
  if (!first) return target;
  const box = boundsOf([first]);
  const side = (a: Axis): Range => {
    const low = box[a][0] + target[a][0] - all[a][0];
    const alone = Math.abs(span(box[a]) - span(all[a])) < 0.5;
    return [low, low + (alone ? span(target[a]) : span(box[a]))];
  };
  return { x: side("x"), y: side("y"), z: side("z") };
}

/**
 * The change that leaves the part filling `target`. A part of the generator keeps being its own and
 * carries a size and a shift; an added one is written again where it is now. `null`: nothing to do.
 */
export function fitPart(plan: PlanDoc, id: string, part: string, target: Box): PartChange | null {
  const now = drawn(plan, id);
  const box = partBox(plan, id, part);
  if (!now || !box) return null;
  const moved = AXES.filter(
    (a) => Math.abs(box[a][0] - target[a][0]) > 0.5 || Math.abs(box[a][1] - target[a][1]) > 0.5,
  );
  if (moved.length === 0) return null;
  const own = now.piece.component?.parts[part];
  if (own?.shape) {
    const one = own.shape.repeat ? oneOf(now.made, part, box, target) : target;
    return {
      part,
      shape: { ...own.shape, ...spansOf(one, now.frame) },
      size: null,
      shift: null,
      z: null,
    };
  }
  const spec = partSpec(now.piece.component, part);
  const size = { ...spec.size };
  for (const axis of moved) {
    if (Math.abs(span(target[axis]) - span(box[axis])) > 0.5) {
      size[SIZE_KEY[axis]] = Math.max(1, round(span(target[axis])));
    }
  }
  const sized = Object.keys(size).length > 0 ? { size } : {};
  // Where the new size leaves it depends on what it is flush with: it is drawn once to see.
  const trial = changed(plan, id, { part, ...sized });
  const after = partBox(trial, id, part) ?? box;
  const shift = { ...spec.shift };
  for (const axis of AXES) {
    let low = target[axis][0];
    if (!moved.includes(axis)) {
      // A round part also thickens on a side nobody pulled: the side by the edge of the piece
      // stays where it was, so it does not stick out.
      const length = span(after[axis]);
      if (Math.abs(length - span(box[axis])) <= 0.5) continue;
      const toFirst = box[axis][0] - now.frame[axis][0];
      const toLast = now.frame[axis][1] - box[axis][1];
      if (Math.abs(toFirst - toLast) < 1) continue;
      low = toFirst < toLast ? box[axis][0] : box[axis][1] - length;
    }
    const by = round((shift[axis] ?? 0) + low - after[axis][0]);
    if (by === 0) delete shift[axis];
    else shift[axis] = by;
  }
  return { part, ...sized, shift: Object.keys(shift).length > 0 ? shift : null };
}

/**
 * Another one like it, a bit apart along its thinnest side, toward the middle of the piece.
 * `undefined`: there is nothing to copy.
 */
export function copyPart(
  plan: PlanDoc,
  id: string,
  part: string,
): { part: string; change: PartChange } | undefined {
  const now = drawn(plan, id);
  const box = partBox(plan, id, part);
  if (!now || !box) return undefined;
  const taken = Object.keys(now.piece.component?.parts ?? {});
  let n = 1;
  while (taken.includes(`copia_${n}`)) n++;
  const thin = AXES.reduce((a, b) => (span(box[b]) < span(box[a]) ? b : a));
  const step = Math.max(100, 2 * span(box[thin]));
  const middle = (r: Range): number => (r[0] + r[1]) / 2;
  const by = middle(box[thin]) > middle(now.frame[thin]) ? -step : step;
  const moved: Box = { ...box, [thin]: [box[thin][0] + by, box[thin][1] + by] };
  const spec = partSpec(now.piece.component, part);
  const tubes = now.made.parts
    .find((p) => p.id === part)
    ?.solids.every((s) => s.shape.kind === "tube");
  const axis: Axis = AXES.reduce((a, b) => (span(box[b]) > span(box[a]) ? b : a));
  const name = spec.name ?? partName(part, {}).replace(/[«»]| \(.*\)/g, "");
  return {
    part: `copia_${n}`,
    change: {
      part: `copia_${n}`,
      name: (name.startsWith("copia") ? name : `copia de ${name}`).slice(0, 80),
      shape: {
        ...(tubes ? { kind: "tube" as const, axis } : { kind: "box" as const }),
        ...spansOf(moved, now.frame),
      },
      ...(spec.material ? { material: spec.material } : {}),
      ...(spec.surface ? { surface: spec.surface } : {}),
    },
  };
}

/** An added part goes away; one of the generator stays listed, taken out. */
export function removePart(plan: PlanDoc, id: string, part: string): PartChange {
  const added = plan.equipment[id]?.component?.parts[part]?.shape !== undefined;
  return added ? { part, reset: true } : { part, hidden: true };
}

export const NEW_PARTS = ["tablero", "caja", "tubo", "pata"] as const;
export type NewPart = (typeof NEW_PARTS)[number];

/** A board, a box, a tube or a leg, put where it can be seen and then moved by hand. */
export function newPart(
  plan: PlanDoc,
  id: string,
  kind: NewPart,
): { part: string; change: PartChange } | undefined {
  const now = drawn(plan, id);
  if (!now) return undefined;
  const taken = Object.keys(now.piece.component?.parts ?? {});
  let n = 1;
  while (taken.includes(`${kind}_${n}`)) n++;
  // The first place where it does not go inside another of its kind: on top of one it would not show.
  const used = taken
    .filter((other) => other.startsWith(`${kind}_`))
    .map((other) => partBox(plan, id, other))
    .filter((box) => box !== undefined);
  const shape = places(kind, now.frame).find((candidate) => {
    const box = boundsOf(addedShapes(candidate, now.frame));
    return !used.some((other) => overlaps(box, other));
  });
  if (!shape) return undefined;
  const part = `${kind}_${n}`;
  return { part, change: { part, name: `${kind} ${n}`, shape } };
}

const overlaps = (a: Box, b: Box): boolean =>
  AXES.every((axis) => Math.min(a[axis][1], b[axis][1]) - Math.max(a[axis][0], b[axis][0]) > 0.5);

/** Where each kind of new part may go, the most likely first. */
function places(kind: NewPart, frame: Bounds): PartShape[] {
  const full: AxisSpan = { at: "center" };
  const middle = (size: number): AxisSpan => ({ at: "center", size });
  // Boards and tubes: on top, near the floor, halfway, and then between them.
  const heights = (size: number): AxisSpan[] => [
    { at: "end", size },
    { at: "start", gap: 100, size },
    { at: "center", size },
    ...[1 / 4, 3 / 4, 1 / 8, 3 / 8, 5 / 8, 7 / 8].map((share): AxisSpan => ({
      at: "start",
      gap: round(share * span(frame.z)),
      size,
    })),
  ];
  if (kind === "tablero") {
    return heights(25).map((z) => ({ kind: "box", x: full, y: full, z }));
  }
  if (kind === "tubo") {
    return heights(30).map((z) => ({ kind: "tube", axis: "x", x: full, y: middle(30), z }));
  }
  if (kind === "caja") {
    const sides = ["center", "start", "end"] as const;
    const floors = [0, 200, 400].flatMap((gap) =>
      sides.flatMap((y) => sides.map((x) => ({ x, y, gap }))),
    );
    return floors.map(({ x, y, gap }) => ({
      kind: "box",
      x: { at: x, size: 200 },
      y: { at: y, size: 200 },
      z: { at: "start", gap, size: 200 },
    }));
  }
  // The four corners, then halfway along each side.
  const spots = [
    ["start", "start"],
    ["end", "start"],
    ["start", "end"],
    ["end", "end"],
    ["center", "start"],
    ["center", "end"],
    ["start", "center"],
    ["end", "center"],
    ["center", "center"],
  ] as const;
  return spots.map(([x, y]) => ({
    kind: "box",
    x: { at: x, size: 40 },
    y: { at: y, size: 40 },
    z: full,
  }));
}

/** How an added part is repeated now. `undefined`: the part was not added. */
export function repeatOf(
  plan: PlanDoc,
  id: string,
  part: string,
): PartShape["repeat"] | null | undefined {
  const shape = plan.equipment[id]?.component?.parts[part]?.shape;
  return shape ? (shape.repeat ?? null) : undefined;
}

/**
 * `count` equal ones with `gap` mm clear between them. Fewer than two: just the one. `undefined`:
 * they would not fit in the piece.
 */
export function repeatPart(
  plan: PlanDoc,
  id: string,
  part: string,
  along: Axis,
  count: number,
  gap: number,
): PartChange | undefined {
  const own = plan.equipment[id]?.component?.parts[part];
  if (!own?.shape) return undefined;
  const shape: PartShape = { ...own.shape };
  delete shape.repeat;
  if (count < 2) return { part, count: null, shape };
  const one = drawn(plan, id);
  if (!one) return undefined;
  const [low, high] = one.frame[along];
  const all = boundsOf(addedShapes({ ...shape, repeat: { along, count, gap } }, one.frame))[along];
  // One that already sticks out, as before or after an edge, only may not grow longer than the piece.
  const first = boundsOf(addedShapes(shape, one.frame))[along];
  const inside = first[0] >= low - 1 && first[1] <= high + 1;
  const fits = inside ? all[0] >= low - 1 && all[1] <= high + 1 : span(all) <= high - low + 1;
  if (!fits) return undefined;
  return { part, count: null, shape: { ...shape, repeat: { along, count, gap } } };
}
