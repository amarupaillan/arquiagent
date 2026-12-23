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

/** Nobody saw how thick the wall is. It grows outwards, so the room does not change. */
const WALL_THICKNESS_MM = 100;
/** Nobody saw the ceiling. Only to draw the walls: it is said in the warnings. */
export const WALL_HEIGHT_MM = 2400;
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

/** Walls with their openings cut, floor and ceiling. All of it comes from the scan. */
export function shellSolids(room: Room): Solid[] {
  const height = room.ceiling ?? WALL_HEIGHT_MM;
  const walls = room.walls.map((wall, i) => {
    const thickness = wall.thickness ?? WALL_THICKNESS_MM;
    const cuts = room.openings
      .filter((o) => o.wall === wall.id)
      .map((o) => ({
        id: `vano/${o.id}`,
        s0: o.offset,
        s1: o.offset + o.width,
        z0: o.bottom,
        z1: o.bottom + o.height,
      }));
    const shape = prism(outline(room.walls, i), 0, height, {
      edge_faces: ["left", "end", "right", "start"],
      axis: { a: flip(wall.a), b: flip(wall.b), thickness },
      cuts,
    });
    const assumed = wall.thickness === null || room.ceiling === null;
    return solid(`muro/${wall.id}`, "wall", "wall", shape, assumed);
  });
  const floor = solid("piso", "floor", "floor", prism(room.corners, -SLAB_MM, 0));
  if (room.ceiling === null) return [...walls, floor];
  const top = prism(room.corners, height, height + SLAB_MM);
  return [...walls, floor, solid("cielo", "ceiling", "ceiling", top)];
}

/** Inner face as scanned, outer one moved out by the thickness, and the corners where they meet. */
function outline(walls: readonly RoomWall[], i: number): Vec2[] {
  const at = (k: number) => walls[(k + walls.length) % walls.length] as RoomWall;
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
function outward(wall: RoomWall, p: Vec2): Vec2 {
  const [d, t] = [direction(wall), wall.thickness ?? WALL_THICKNESS_MM];
  return { x: p.x - d.y * t, y: p.y + d.x * t };
}

/** null when the walls are in line or the corner would end in a needle. */
function outerCorner(before: RoomWall, after: RoomWall, corner: Vec2): Vec2 | null {
  const [d, e] = [direction(before), direction(after)];
  const cross = d.x * e.y - d.y * e.x;
  if (Math.abs(cross) < 0.1) return null;
  const [p, q] = [outward(before, corner), outward(after, corner)];
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / cross;
  const meet = { x: p.x + d.x * t, y: p.y + d.y * t };
  const thickest = Math.max(
    before.thickness ?? WALL_THICKNESS_MM,
    after.thickness ?? WALL_THICKNESS_MM,
  );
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

export function drawTemplate({ id, plantilla, box }: Equipment): Solid[] {
  return equipmentSolids({
    id: `equipo/${id}`,
    ...DRAWN_AS[plantilla],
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
