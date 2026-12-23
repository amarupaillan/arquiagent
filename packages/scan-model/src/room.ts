import type { ScanGeometry } from "@arquiagent/scan-contract";
import { insidePolygon, type Vec2, type Vec3 } from "@arquiagent/scene-core";

/** A scanned box in millimetres. Same axes as the scan: y UP, front towards -y at angle 0. */
export interface RoomBox {
  readonly id: string;
  readonly center: Vec3;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly angle: number;
  /** One standard deviation of each size, mm. */
  readonly error: {
    readonly width: number;
    readonly depth: number;
    readonly height: number;
    readonly base: number;
  };
}

export interface RoomWall {
  readonly id: string;
  /** Ends of its inner face. */
  readonly a: Vec2;
  readonly b: Vec2;
  readonly length: number;
  /** null: only one face was seen. */
  readonly thickness: number | null;
}

export type RoomPhoto = ScanGeometry["photos"][number];

/** The scan in millimetres. The only thing done to it is to multiply. */
export interface Room {
  readonly corners: readonly Vec2[];
  readonly walls: readonly RoomWall[];
  readonly ceiling: number | null;
  readonly openings: ScanGeometry["openings"];
  readonly boxes: readonly RoomBox[];
  readonly photos: readonly RoomPhoto[];
}

export function toRoom(geometry: ScanGeometry, mmPerUnit: number): Room {
  if (!(Number.isFinite(mmPerUnit) && mmPerUnit > 0)) {
    throw new Error("La escala tiene que ser un número mayor que cero.");
  }
  const mm = (value: number) => value * mmPerUnit;
  const point = (p: Vec3): Vec3 => ({ x: mm(p.x), y: mm(p.y), z: mm(p.z) });
  const corners = geometry.corners.map(({ x, y }) => ({ x: mm(x), y: mm(y) }));
  return {
    corners,
    walls: geometry.walls.map(({ id, thickness }, i) => {
      // The contract guarantees one wall per corner, in order.
      const a = corners[i] as Vec2;
      const b = corners[(i + 1) % corners.length] as Vec2;
      return {
        id,
        a,
        b,
        length: Math.hypot(b.x - a.x, b.y - a.y),
        thickness: thickness === undefined ? null : mm(thickness),
      };
    }),
    ceiling: geometry.ceiling && mm(geometry.ceiling.height),
    openings: geometry.openings.map((o) => ({
      ...o,
      offset: mm(o.offset),
      width: mm(o.width),
      bottom: mm(o.bottom),
      height: mm(o.height),
      sigma: mm(o.sigma),
    })),
    boxes: geometry.boxes.map((b) => ({
      id: b.id,
      center: point(b.center),
      width: mm(b.width),
      depth: mm(b.depth),
      height: mm(b.height),
      angle: b.angle,
      error: { width: mm(b.sigma), depth: mm(b.sigma), height: mm(b.sigma), base: mm(b.sigma) },
    })),
    photos: geometry.photos.map((p) => ({ ...p, position: point(p.position) })),
  };
}

export type Frame = Pick<RoomBox, "center" | "angle">;

const turned = (p: Vec2, degrees: number): Vec2 => {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
};

/** From the room to a box: its centre is 0, its lower face z 0, its front -y. */
export function toLocal({ center, angle }: Frame, p: Vec3): Vec3 {
  return { ...turned({ x: p.x - center.x, y: p.y - center.y }, -angle), z: p.z - center.z };
}

export function fromLocal({ center, angle }: Frame, p: Vec3): Vec3 {
  const { x, y } = turned(p, angle);
  return { x: center.x + x, y: center.y + y, z: center.z + p.z };
}

export function cornersOf(box: Omit<RoomBox, "id" | "error">): Vec3[] {
  const [w, d] = [box.width / 2, box.depth / 2];
  return [0, box.height].flatMap((z) =>
    [
      { x: -w, y: -d, z },
      { x: w, y: -d, z },
      { x: w, y: d, z },
      { x: -w, y: d, z },
    ].map((p) => fromLocal(box, p)),
  );
}

/** v turned by the unit quaternion [w, x, y, z]. */
function rotate([w, x, y, z]: RoomPhoto["rotation"], v: Vec3): Vec3 {
  const [cx, cy, cz] = [y * v.z - z * v.y, z * v.x - x * v.z, x * v.y - y * v.x];
  return {
    x: v.x + 2 * (w * cx + y * cz - z * cy),
    y: v.y + 2 * (w * cy + z * cx - x * cz),
    z: v.z + 2 * (w * cz + x * cy - y * cx),
  };
}

/** Direction in the room of a place of the photo (0 to 1 from the left and from the top). */
export function rayOf(photo: RoomPhoto, u: number, v: number): Vec3 {
  return rotate(photo.rotation, {
    x: ((u - 0.5) * photo.width_px) / photo.focal_px,
    y: ((v - 0.5) * photo.height_px) / photo.focal_px,
    z: 1,
  });
}

/** Where a point of the room falls in the photo, or null when it is behind the camera. */
export function project(photo: RoomPhoto, p: Vec3): { u: number; v: number } | null {
  const [w, x, y, z] = photo.rotation;
  const { position: o } = photo;
  const c = rotate([w, -x, -y, -z], { x: p.x - o.x, y: p.y - o.y, z: p.z - o.z });
  if (c.z < 1) return null;
  return {
    u: 0.5 + (photo.focal_px * c.x) / c.z / photo.width_px,
    v: 0.5 + (photo.focal_px * c.y) / c.z / photo.height_px,
  };
}

/** A point just past the end of a wall still counts as on it, mm. */
const EDGE_SLACK = 50;

export interface WallHit {
  readonly wall: number;
  readonly along: number;
  readonly point: Vec3;
}

/** First wall that a ray meets from inside the room. */
export function hitWall(room: Room, from: Vec3, ray: Vec3, slack = EDGE_SLACK): WallHit | null {
  let best: (WallHit & { t: number }) | null = null;
  for (const [index, { a, b, length }] of room.walls.entries()) {
    const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    // Corners go clockwise, so the outside is on the left of the wall.
    const speed = ray.y * d.x - ray.x * d.y;
    if (!(speed > 1e-9)) continue;
    const t = ((a.y - from.y) * d.x - (a.x - from.x) * d.y) / speed;
    if (!(t > 0) || (best && t >= best.t)) continue;
    const point = { x: from.x + ray.x * t, y: from.y + ray.y * t, z: from.z + ray.z * t };
    const along = (point.x - a.x) * d.x + (point.y - a.y) * d.y;
    if (along < -slack || along > length + slack) continue;
    best = { wall: index, along: Math.min(length, Math.max(0, along)), point, t };
  }
  return best && { wall: best.wall, along: best.along, point: best.point };
}

/** null too when a wall is in between. */
export function hitFloor(room: Room, from: Vec3, ray: Vec3): Vec3 | null {
  if (ray.z > -1e-9) return null;
  const t = -from.z / ray.z;
  const point = { x: from.x + ray.x * t, y: from.y + ray.y * t, z: 0 };
  if (!(t > 0) || !insidePolygon(point, room.corners)) return null;
  // Still over the floor when it meets a wall: it never got there.
  const wall = hitWall(room, from, ray, 0);
  return wall && wall.point.z > 1 ? null : point;
}
