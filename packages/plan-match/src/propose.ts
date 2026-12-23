import type { Op, Wall } from "@arquiagent/ops-schema";
import { apply, BLOCKING_CODES, type Doc, validate } from "@arquiagent/plan-core";
import type { Change, Difference } from "./differences.ts";
import { dist, dot, type Point, sub, unit } from "./geometry.ts";

export interface Accepted {
  /** `Difference.id`. */
  readonly id: string;
  /** Which of its choices. */
  readonly choice: number;
}

export type Proposal =
  | {
      readonly ok: true;
      /** To apply over `plan`, all together. They are not applied: a person accepts them. */
      readonly ops: Op[];
      readonly doc: Doc;
      /** What was fine in the plan and stops being it, in words. */
      readonly check: string[];
    }
  | { readonly ok: false; readonly id: string; readonly message: string };

const NOT_POSSIBLE = "No pude hacer este cambio en el plano. Hágalo a mano.";

/**
 * Turns what the architect accepted into operations. `plan` is not touched. Walls go first, because
 * the rest hangs on them, and a door that nobody spoke of stays where it was.
 */
export function propose(
  plan: Doc,
  differences: readonly Difference[],
  accepted: readonly Accepted[],
): Proposal {
  let doc = plan;
  const ops: Op[] = [];
  const list = accepted.flatMap(({ id, choice }) => {
    const changes = differences.find((item) => item.id === id)?.choices[choice]?.changes;
    return (changes ?? [null]).map((change) => ({ id, change }));
  });
  const order = (change: Change | null): number => (change?.kind === "wall" ? 0 : 1);
  for (const { id, change } of [...list].sort((a, b) => order(a.change) - order(b.change))) {
    const step = change && stepOf(doc, change);
    const result = step && apply(doc, step);
    if (!step || !result?.ok) return { ok: false, id, message: NOT_POSSIBLE };
    if (change.kind === "wall" && !moved(doc, result.value, change)) {
      return { ok: false, id, message: NOT_POSSIBLE };
    }
    ops.push(...step);
    doc = result.value;
  }
  const before = new Set(blocking(plan));
  return { ok: true, ops, doc, check: blocking(doc).filter((text) => !before.has(text)) };
}

const blocking = (doc: Doc): string[] =>
  validate(doc).flatMap(({ code, message }) => (BLOCKING_CODES.has(code) ? [message] : []));

/** A wall end near another one snaps to it: then it did not go where it was asked to. */
function moved(before: Doc, after: Doc, { id, by }: Change & { kind: "wall" }): boolean {
  const [from, to] = [before.walls[id], after.walls[id]];
  if (!from || !to) return false;
  const across = unit(by);
  return [sub(to.a, from.a), sub(to.b, from.b)].every(
    (step) => Math.abs(dot(step, across) - Math.hypot(by.x, by.y)) < 1,
  );
}

function stepOf(doc: Doc, change: Change): Op[] | null {
  switch (change.kind) {
    case "wall":
      return moveWall(doc, change.id, change.by);
    case "opening": {
      const wall = doc.walls[change.wall];
      if (!wall) return null;
      const { id, center, patch, facts } = change;
      const current = id === undefined ? undefined : doc.openings[id];
      const width = patch.width ?? current?.width;
      if (width === undefined) return null;
      // Al cambiar solo el ancho, el medio queda donde estaba.
      const middle = center ?? (current && centerOf(wall, current));
      if (!middle) return null;
      const offset = fitted(
        dot(sub(middle, wall.a), unit(sub(wall.b, wall.a))) - width / 2,
        width,
        wall,
      );
      if (offset === null) return null;
      if (id !== undefined) {
        return [{ op: "opening.set", id, patch: { ...patch, offset } }, ...factOps(id, facts)];
      }
      const { type } = patch;
      if (!type) return null;
      const fresh = freeId(doc, "o", doc.openings);
      return [
        { op: "opening.add", ...patch, id: fresh, wall_id: wall.id, offset, width, type },
        ...factOps(fresh, facts),
      ];
    }
    case "equipment": {
      const { id, piece, facts } = change;
      const { position, rotation, footprint, label, ...rest } = piece;
      if (id !== undefined) return [{ op: "equipment.move", id, position, rotation }];
      if (label === undefined) return null;
      const fresh = freeId(doc, "e", doc.equipment);
      return [
        {
          op: "equipment.place",
          id: fresh,
          label,
          position,
          rotation,
          footprint,
          state: "existing",
          ...rest,
        },
        ...factOps(fresh, facts),
      ];
    }
    case "ceiling": {
      const { height, polygon, fact } = change;
      if (polygon === null) {
        return [
          { op: "level.set", patch: { ceiling_h: height } },
          { op: "fact.set", key: "level.ceiling_h", fact },
        ];
      }
      return [
        {
          op: "ceiling.add",
          polygon: polygon.map(({ x, y }) => ({ x, y })),
          shape: { kind: "flat", h: height },
        },
      ];
    }
  }
}

const factOps = (id: string, facts: Readonly<Record<string, unknown>>): Op[] =>
  Object.entries(facts).map(
    ([field, fact]) => ({ op: "fact.set", key: `${id}.${field}`, fact }) as Op,
  );

function freeId(doc: Doc, prefix: string, used: Readonly<Record<string, unknown>>): string {
  let n = (doc.seq?.[prefix] ?? 0) + 1;
  while (Object.hasOwn(used, `${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

const centerOf = (wall: Wall, { offset, width }: { offset: number; width: number }): Point => {
  const dir = unit(sub(wall.b, wall.a));
  const at = offset + width / 2;
  return { x: wall.a.x + dir.x * at, y: wall.a.y + dir.y * at };
};

/** An opening that goes a little past the end of its wall is pushed in. More than that, no. */
function fitted(offset: number, width: number, wall: Wall): number | null {
  const last = dist(wall.a, wall.b) - width;
  const inside = Math.max(0, Math.min(last, offset));
  return last < 0 || Math.abs(inside - offset) > 100 ? null : inside;
}

/**
 * The plan keeps an opening by its distance to the start of its wall. When a wall moves, the ones at
 * its ends get longer or shorter, and their doors would go with them: here they stay in place.
 */
function moveWall(doc: Doc, id: string, by: Point): Op[] | null {
  const move: Op = { op: "wall.move", id, delta: { x: by.x, y: by.y } };
  const bare = apply({ ...doc, openings: {} }, [
    ...Object.values(doc.dimensions).map((dim): Op => ({ op: "dim.delete", id: dim.id })),
    move,
  ]);
  const plain = apply(doc, [move]);
  const after = plain.ok ? plain : bare;
  if (!after.ok) return null;
  const [first, last]: [Op[], Op[]] = [[], []];
  for (const opening of Object.values(doc.openings)) {
    const [was, is] = [doc.walls[opening.wall_id], after.value.walls[opening.wall_id]];
    if (!was || !is || opening.wall_id === id) continue;
    const center = centerOf(was, opening);
    const offset = dot(sub(center, is.a), unit(sub(is.b, is.a))) - opening.width / 2;
    if (Math.abs(offset - opening.offset) < 0.5) continue;
    const kept = fitted(offset, opening.width, is);
    if (kept === null) return null;
    // Antes de acortar el muro se corre hacia el inicio; después de alargarlo, hacia el final.
    (kept < opening.offset ? first : last).push({
      op: "opening.move",
      id: opening.id,
      wall_id: opening.wall_id,
      offset: kept,
    });
  }
  const facts = Object.keys(doc.facts).flatMap((key): Op[] => {
    const wall = key.endsWith(".length") ? key.slice(0, -".length".length) : "";
    const [was, is] = [doc.walls[wall], after.value.walls[wall]];
    // El largo que alguien midió ya no es el de este muro.
    return was && is && Math.abs(dist(was.a, was.b) - dist(is.a, is.b)) > 0.5
      ? [{ op: "fact.set", key, fact: null }]
      : [];
  });
  return [...first, move, ...last, ...facts];
}
