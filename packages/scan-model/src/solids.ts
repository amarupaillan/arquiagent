import {
  equipmentSolids,
  type PrismShape,
  shortHash,
  type Solid,
  type Vec2,
} from "@arquiagent/scene-core";
import type { Template } from "./answer.ts";
import type { Equipment, Installation } from "./resolve.ts";
import type { Room, RoomBox, RoomWall } from "./room.ts";
import { cornersOf } from "./room.ts";

/**
 * Nobody saw how thick the wall is. It grows outwards, so the room does not change, and it stops
 * where the room is again on the other side.
 */
const WALL_THICKNESS_MM = 100;
/** Nobody saw the ceiling. Only to draw the walls: it is said in the warnings. */
const WALL_HEIGHT_MM = 2400;
/** Wall left over the highest opening. */
const LINTEL_MM = 100;
const SLAB_MM = 100;
const MARK_MM = 120;
const MARK_DEEP_MM = 30;

/** The plan has y DOWN and the scan y UP. */
const flip = ({ x, y }: Vec2): Vec2 => ({ x, y: 0 - y });

const prism = (
  footprint: readonly Vec2[],
  z0: number,
  z1: number,
  more: Partial<PrismShape> = {},
): PrismShape => ({
  kind: "prism",
  footprint: footprint.map(flip),
  edge_faces: footprint.map(() => "side" as const),
  z0,
  z1,
  ...more,
});

/** Every name starts with what it is, so that an id of the scan never meets another. */
const solid = (
  id: string,
  entity_type: Solid["entity_type"],
  look: string,
  shape: PrismShape,
  assumed = false,
): Solid => ({
  id,
  entity: id,
  entity_type,
  state: "existing",
  shape,
  look,
  assumed,
  hash: shortHash(shape),
});

export const wallHeight = ({ ceiling, openings }: Room): number =>
  ceiling ?? Math.max(WALL_HEIGHT_MM, ...openings.map((o) => o.bottom + o.height + LINTEL_MM));

/** A wall that already has a thickness, seen or assumed. */
type Drawn = RoomWall & { readonly thickness: number };

function assumeThickness(walls: readonly RoomWall[]): Drawn[] {
  return walls.map((wall, i) => ({
    ...wall,
    thickness: wall.thickness ?? Math.max(1, Math.min(WALL_THICKNESS_MM, behind(walls, i))),
  }));
}

/** How far behind a wall the face of another one is. Its two neighbours touch it: they do not count. */
function behind(walls: readonly RoomWall[], i: number): number {
  const wall = walls[i] as RoomWall;
  const d = direction(wall);
  const next = (i + 1) % walls.length;
  const before = (i + walls.length - 1) % walls.length;
  let nearest = Infinity;
  for (const [j, { a, b }] of walls.entries()) {
    if (j === i || j === next || j === before) continue;
    const [p, q] = [a, b].map(({ x, y }) => {
      const [dx, dy] = [x - wall.a.x, y - wall.a.y];
      return { along: dx * d.x + dy * d.y, out: dy * d.x - dx * d.y };
    }) as [{ along: number; out: number }, { along: number; out: number }];
    // Only the part of it that is right behind this wall.
    const from = Math.max(1, Math.min(p.along, q.along));
    const to = Math.min(wall.length - 1, Math.max(p.along, q.along));
    if (from > to) continue;
    const run = q.along - p.along;
    const outs =
      Math.abs(run) < 1e-6
        ? [p.out, q.out]
        : [from, to].map((s) => p.out + ((q.out - p.out) * (s - p.along)) / run);
    for (const out of outs) if (out > 0.5) nearest = Math.min(nearest, out);
  }
  return nearest;
}

/** Walls with their openings cut, floor and ceiling. All of it comes from the scan. */
export function shellSolids(room: Room): Solid[] {
  const height = wallHeight(room);
  const drawn = assumeThickness(room.walls);
  const walls = drawn.map((wall, i) => {
    const { thickness } = wall;
    const cuts = room.openings
      .filter((o) => o.wall === wall.id)
      .map((o) => ({
        id: `vano/${o.id}`,
        s0: o.offset,
        s1: o.offset + o.width,
        z0: o.bottom,
        z1: o.bottom + o.height,
      }));
    const shape = prism(outline(drawn, i), 0, height, {
      edge_faces: ["left", "end", "right", "start"],
      axis: { a: flip(wall.a), b: flip(wall.b), thickness },
      cuts,
    });
    const assumed = room.walls[i]?.thickness === null || room.ceiling === null;
    return solid(`muro/${wall.id}`, "wall", "wall", shape, assumed);
  });
  const floor = solid("piso", "floor", "floor", prism(room.corners, -SLAB_MM, 0));
  if (room.ceiling === null) return [...walls, floor];
  const top = prism(room.corners, height, height + SLAB_MM);
  return [...walls, floor, solid("cielo", "ceiling", "ceiling", top)];
}

/** Inner face as scanned, outer one moved out by the thickness, and the corners where they meet. */
function outline(walls: readonly Drawn[], i: number): Vec2[] {
  const at = (k: number) => walls[(k + walls.length) % walls.length] as Drawn;
  const wall = at(i);
  const start = outerCorner(at(i - 1), wall, wall.a);
  const end = outerCorner(wall, at(i + 1), wall.b);
  const [p, q] = [start ?? outward(wall, wall.a), end ?? outward(wall, wall.b)];
  const d = direction(wall);
  // In a very short wall the two corners may cross: then it ends square.
  const forward = (q.x - p.x) * d.x + (q.y - p.y) * d.y > 1;
  return forward
    ? [wall.a, wall.b, q, p]
    : [wall.a, wall.b, outward(wall, wall.b), outward(wall, wall.a)];
}

const direction = ({ a, b, length }: RoomWall): Vec2 => ({
  x: (b.x - a.x) / length,
  y: (b.y - a.y) / length,
});

/** Corners go clockwise with y up, so the outside is on the left. */
function outward(wall: Drawn, p: Vec2): Vec2 {
  const [d, t] = [direction(wall), wall.thickness];
  return { x: p.x - d.y * t, y: p.y + d.x * t };
}

/** null when the walls are in line or the corner would end in a needle. */
function outerCorner(before: Drawn, after: Drawn, corner: Vec2): Vec2 | null {
  const [d, e] = [direction(before), direction(after)];
  const cross = d.x * e.y - d.y * e.x;
  if (Math.abs(cross) < 0.1) return null;
  const [p, q] = [outward(before, corner), outward(after, corner)];
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / cross;
  const meet = { x: p.x + d.x * t, y: p.y + d.y * t };
  const thickest = Math.max(before.thickness, after.thickness);
  return Math.hypot(meet.x - corner.x, meet.y - corner.y) > 3 * thickest ? null : meet;
}

/** Handles and taps stand out in front of the box, as in the plan. Never more than this, mm. */
export const TEMPLATE_SLACK_MM = 60;

/** Words that `classifyEquipment` knows. The name that the model wrote never decides the shape. */
const DRAWN_AS: Readonly<Record<Template, { label: string; mount: "floor" | "wall" }>> = {
  meson: { label: "mesón", mount: "floor" },
  lavafondos: { label: "lavafondos", mount: "floor" },
  repisa: { label: "repisa", mount: "wall" },
  campana: { label: "campana", mount: "wall" },
  horno: { label: "horno", mount: "floor" },
  cocina: { label: "cocina", mount: "floor" },
  refrigerador: { label: "refrigerador", mount: "floor" },
  generico: { label: "volumen", mount: "floor" },
};

export function drawTemplate({ id, plantilla, box, tazas }: Equipment): Solid[] {
  const drawn = DRAWN_AS[plantilla];
  const bowls = plantilla === "lavafondos" && tazas !== null ? ` ${tazas} tazas` : "";
  return equipmentSolids({
    id: `equipo/${id}`,
    mount: drawn.mount,
    label: drawn.label + bowls,
    footprint: { w: box.width, d: box.depth },
    height: box.height,
    base_z: box.center.z,
    position: flip(box.center),
    // Clockwise in the plan, counterclockwise in the scan. The front looks the same way in both.
    rotation: 0 - box.angle,
    provisional: true,
    state: "existing",
  }).solids;
}

/** The scanned box as it is. */
export function drawVolume(id: string, box: Omit<RoomBox, "id" | "error">): Solid {
  const base = cornersOf(box).slice(0, 4);
  const shape = prism(base, box.center.z, box.center.z + box.height);
  const drawn = solid(`equipo/${id}/volumen`, "equipment", "unknown", shape, true);
  return { ...drawn, entity: `equipo/${id}` };
}

/** A small plate on the wall or on the floor. It marks a place, it does not draw the thing. */
export function drawMark(room: Room, { id, point, wall }: Installation): Solid {
  const on = wall === null ? undefined : room.walls[wall];
  const half = MARK_MM / 2;
  const d = on ? direction(on) : { x: 1, y: 0 };
  const along = (s: number, inside: number): Vec2 => ({
    x: point.x + d.x * s + d.y * inside,
    y: point.y + d.y * s - d.x * inside,
  });
  const [near, far] = on ? [0, MARK_DEEP_MM] : [-half, half];
  const footprint = [along(-half, near), along(half, near), along(half, far), along(-half, far)];
  const [z0, z1] = on ? [point.z - half, point.z + half] : [0, MARK_DEEP_MM];
  const shape = prism(footprint, z0, z1);
  return solid(`instalacion/${id}`, "element", "burner", shape, true);
}
