/**
 * What the pencil does to one part in the designer (move, stretch, copy, take out), said as the same
 * changes the sheet and the assistant use. Boxes are in the frame of the piece, mm.
 */
import { type AxisSpan, type PartChange, partSpec } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { changeComponent, partName } from "@arquiagent/plan-core";

import { drawEquipment } from "../equipment.ts";
import { AXES, type Axis, type Bounds, boundsOf, type Range, span } from "./shape.ts";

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
    return {
      part,
      shape: { ...own.shape, ...spansOf(target, now.frame) },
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
