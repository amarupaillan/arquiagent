import type { Opening, Wall } from "@arquiagent/ops-schema";

import { applyComponent, type Made, materialSeen } from "./component/apply.ts";
import { doorParts, leafDepth } from "./doors.ts";
import { askedCount, type Part, partOf, placeAlong } from "./equipment/kit.ts";
import { alongWall, ASSUMED, box, makeSolid } from "./make.ts";
import type { Cut, Solid, Vec2 } from "./types.ts";

export function openingHeights(o: Opening): { sill: number; head: number; assumed: boolean } {
  const sill = o.sill ?? (o.type === "window" ? ASSUMED.windowSill : 0);
  const head =
    o.head ??
    (o.type === "window"
      ? Math.max(ASSUMED.windowHead, sill + 600)
      : o.type === "door"
        ? ASSUMED.doorHead
        : ASSUMED.passHead);
  return {
    sill,
    head,
    assumed: o.head === undefined || (o.type === "window" && o.sill === undefined),
  };
}

const FRAME = 40;
const PROUD = 5;
const LEAF = 40;
const GAP = 3;

interface Ranges {
  readonly s0: number;
  readonly s1: number;
  readonly k0: number;
  readonly k1: number;
  readonly z0: number;
  readonly z1: number;
}
/** A part along the wall: `s` from its start, `k` across it. */
interface Piece {
  readonly name: string;
  readonly look: string;
  readonly at: Ranges;
  readonly on?: string;
}

/** The side of the wall the leaf is on. From there, that is the front of a door. */
const sideOf = (o: Opening): 1 | -1 => (o.type === "door" && o.swing === "right" ? -1 : 1);

/** Frame, leaf and glass. All of them are picked as the opening, not as the wall. */
export function openingParts(o: Opening, cut: Cut, wall: Wall): Solid[] {
  const dir = alongWall(wall);
  const pieces = piecesOf(o, cut, wall);
  const { assumed } = openingHeights(o);
  const common = {
    entity: o.id,
    entity_type: "opening" as const,
    state: o.state ?? wall.kind,
    assumed,
  };
  const usual = pieces.map(({ name, look, at }) =>
    makeSolid({
      ...common,
      id: `${o.id}/${name}`,
      look,
      part: partOf(name),
      shape: box(wall.a, dir, at),
    }),
  );
  if (o.component === undefined) return usual;

  const { made, parts } = changed(o, cut, wall.thickness, pieces);
  const drawn = new Map(parts.map((part, i) => [part.shape, usual[i]]));
  const side = sideOf(o);
  const s = (cut.s0 + cut.s1) / 2;
  const middle = { x: wall.a.x + dir.x * s, y: wall.a.y + dir.y * s };
  return made.parts.flatMap((from) =>
    (from.hidden ? [] : from.solids).map((part) => {
      const material = materialSeen(from, part.look);
      // What nobody touched stays exactly as it was: it is not a change.
      const same = drawn.get(part.shape);
      const { x, y } = dir;
      return makeSolid({
        ...common,
        id: `${o.id}/${part.name}`,
        look: part.look,
        part: part.part,
        ...(material === undefined ? {} : { material }),
        shape: same?.shape ?? placeAlong(part.shape, middle, { x: side * x, y: side * y }, cut.z0),
      });
    }),
  );
}

/** The opening part by part, in its own frame, from what the plan says of it. */
export function drawOpening(o: Opening, thickness: number): Made {
  const { sill, head } = openingHeights(o);
  const cut = { id: o.id, s0: o.width, s1: 2 * o.width, z0: sill, z1: Math.max(head, sill + 100) };
  // On its own there is no wall to run out of: the rail of a sliding door is seen whole.
  const wall = { a: { x: 0, y: 0 }, b: { x: 3 * o.width, y: 0 }, thickness };
  return changed(o, cut, thickness, piecesOf(o, cut, wall)).made;
}

/**
 * Frame of an opening: x along the wall from its middle and to the right seen from the front, z from
 * its lower edge. In depth, a door goes from one face of its leaf to the other; a window, of its frame.
 */
function changed(
  o: Opening,
  cut: Cut,
  thickness: number,
  pieces: readonly Piece[],
): { made: Made; parts: Part[] } {
  const side = sideOf(o);
  const middle = (cut.s0 + cut.s1) / 2;
  const origin: Vec2 = { x: -side * middle, y: 0 };
  const parts = pieces.map(({ name, look, at, on }): Part => ({
    name,
    part: partOf(name),
    ...(on === undefined ? {} : { on }),
    look,
    shape: box(origin, { x: side, y: 0 }, { ...at, z0: at.z0 - cut.z0, z1: at.z1 - cut.z0 }),
  }));
  const half = thickness / 2;
  const depth = { door: leafDepth(o.leaf, half), window: [-30, 30], pass: [-half, half] } as const;
  const w = (cut.s1 - cut.s0) / 2;
  const frame = { x: [-w, w], y: depth[o.type], z: [0, cut.z1 - cut.z0] } as const;
  const counted = new Set(["mullion", "strip"]);
  return { made: applyComponent({ parts, frame, counted }, o.component), parts };
}

function piecesOf(o: Opening, cut: Cut, wall: Pick<Wall, "a" | "b" | "thickness">): Piece[] {
  if (o.type === "pass") return [];
  const half = wall.thickness / 2;
  const part = (name: string, look: string, at: Ranges, on?: string): Piece => ({
    name,
    look,
    at,
    ...(on === undefined ? {} : { on }),
  });
  const { s0, s1, z0, z1 } = cut;

  if (o.type === "window") {
    const k = { k0: -30, k1: 30 };
    const inner = { s0: s0 + FRAME, s1: s1 - FRAME, z0: z0 + FRAME, z1: z1 - FRAME };
    const usual = s1 - s0 > 900 ? 1 : 0;
    const mullions = askedCount(o.component, "mullion") ?? usual;
    return [
      part("frame_start", "window_frame", { s0, s1: inner.s0, ...k, z0, z1 }),
      part("frame_end", "window_frame", { s0: inner.s1, s1, ...k, z0, z1 }),
      part("frame_top", "window_frame", { ...inner, ...k, z0: inner.z1, z1 }),
      part("frame_bottom", "window_frame", { ...inner, ...k, z0, z1: inner.z0 }),
      ...Array.from({ length: mullions }, (_, i) => {
        const at = s0 + ((i + 1) * (s1 - s0)) / (mullions + 1);
        const wide = Math.min(20, (0.3 * (s1 - s0)) / (mullions + 1));
        const name = mullions === 1 ? "mullion" : `mullion_${i + 1}`;
        return part(name, "window_frame", {
          ...inner,
          s0: at - wide,
          s1: at + wide,
          k0: -20,
          k1: 20,
        });
      }),
      part("glass", "glass", { ...inner, k0: -3, k1: 3 }),
    ];
  }

  const special = doorParts(o, cut, wall, part);
  if (special) return special;

  const k = { k0: -half - PROUD, k1: half + PROUD };
  const sign = sideOf(o);
  const leafK = sign > 0 ? { k0: half - LEAF, k1: half } : { k0: -half, k1: -half + LEAF };
  const inner = { s0: s0 + FRAME + GAP, s1: s1 - FRAME - GAP, z0: z0 + 5, z1: z1 - FRAME - GAP };
  const hingeAtEnd = (o.hinge ?? (o.swing === "right" ? "end" : "start")) === "end";
  const middle = (s0 + s1) / 2;
  const leaves =
    o.swing === "double"
      ? [
          { s0: inner.s0, s1: middle - 1.5, lock: middle - 60 },
          { s0: middle + 1.5, s1: inner.s1, lock: middle + 60 },
        ]
      : [{ s0: inner.s0, s1: inner.s1, lock: hingeAtEnd ? inner.s0 + 60 : inner.s1 - 60 }];
  const lockZ = Math.min(z0 + 1000, (z0 + z1) / 2);
  return [
    // The floor ends at the middle of the wall: this covers the other half.
    part("threshold", "steel", { s0, s1, k0: -half, k1: half, z0: z0 - 20, z1: z0 + 2 }),
    part("frame_start", "window_frame", { s0, s1: s0 + FRAME, ...k, z0, z1 }),
    part("frame_end", "window_frame", { s0: s1 - FRAME, s1, ...k, z0, z1 }),
    part("frame_top", "window_frame", { s0: s0 + FRAME, s1: s1 - FRAME, ...k, z0: z1 - FRAME, z1 }),
    ...leaves.flatMap((leaf, i) => {
      const suffix = leaves.length > 1 ? `_${i + 1}` : "";
      const name = `leaf${suffix}`;
      const grip = { s0: leaf.lock - 10, s1: leaf.lock + 10, z0: lockZ - 70, z1: lockZ + 70 };
      const { s0, s1 } = leaf;
      return [
        part(name, "door", { s0, s1, ...leafK, z0: inner.z0, z1: inner.z1 }),
        part(`grip_left${suffix}`, "steel", { ...grip, k0: leafK.k1, k1: leafK.k1 + 30 }, name),
        part(`grip_right${suffix}`, "steel", { ...grip, k0: leafK.k0 - 30, k1: leafK.k0 }, name),
      ];
    }),
  ];
}
