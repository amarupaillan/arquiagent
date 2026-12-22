import type { Finish, Material } from "./scene.ts";
import type { SolidMesh, Vec2, Vec3 } from "./types.ts";

/**
 * How a texture falls on a face. The viewer, the exporter and the renderer all call this file, so
 * a joint that is chosen on screen is in the same place in the delivered picture.
 *
 * SIGN CONVENTION
 *   Positions are plan millimetres: x right, y DOWN, z up. That system is left-handed, so it is
 *   easy to paint every wall mirrored. `normal` points out of the piece, towards the viewer, and
 *   for that viewer `u` grows to the RIGHT and `v` grows UP:
 *     walls     u = p . (ny, -nx)   north wall (normal +y): u = x. East wall (normal -x): u = y.
 *               v = height over the finished floor, so the first course starts at the floor.
 *     floors    u = x, v = -y       a text reads well on the plan as it is drawn.
 *     ceilings  u = x, v = y        a text reads well looking up, with the head to the south.
 *     slopes    the same, measured along the face: nothing is stretched.
 *   uv = 1 is one repeat (`tile_mm`). uv (0, 0) is the BOTTOM left of the drawing, while row 0 of
 *   patterns.ts is the TOP: three.js needs `flipY = true`, and a glTF file needs `1 - v`.
 *   Materials without a texture get uv in metres.
 *
 * WHERE THE PATTERN STARTS
 *   At the plan origin, for every piece. Pieces on the same plane therefore share their joints,
 *   also across an opening, and horizontal joints meet at any corner. For the vertical joints to
 *   wrap round a corner too, `anchor` shifts u: see `perimeterAnchor`.
 */

/** Steeper than this is a wall; flatter is a floor. Not 45 degrees, which is a usual chamfer. */
const FLAT = 0.75;
const PLAIN_TILE_MM = 1000;

export type Anchor = (position: Vec3, normal: Vec3) => number;

export function uvFor(
  position: Vec3,
  normal: Vec3,
  finish: Pick<Finish, "rotation"> | undefined,
  material: Pick<Material, "texture">,
  /** Millimetres added to u. */
  anchor = 0,
): [number, number] {
  const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const nx = normal.x / length;
  const ny = normal.y / length;
  const nz = normal.z / length;
  let u: number;
  let v: number;
  if (Math.abs(nz) < FLAT) {
    const flat = Math.hypot(nx, ny);
    u = (position.x * ny - position.y * nx) / flat;
    v = position.z / flat;
  } else {
    const along = Math.sqrt(1 - nx * nx);
    u = position.x / along;
    // Real normal x real u axis, brought back to plan axes.
    v = (-position.y * nz + position.z * ny) / along;
  }
  u += anchor;
  const turn = ((finish?.rotation ?? 0) * Math.PI) / 180;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const tile = material.texture?.tile_mm;
  return [
    (u * c + v * s) / (tile?.w ?? PLAIN_TILE_MM),
    (v * c - u * s) / (tile?.h ?? PLAIN_TILE_MM),
  ];
}

/**
 * Makes tiles wrap round the corners of an outline: the polygon of a room (`inside`) or the
 * footprint of a column (`outside`). Starts at the first point of the polygon; the loop has to
 * close somewhere, so only the corner at that point can have a cut tile on both sides.
 */
export function perimeterAnchor(polygon: readonly Vec2[], seen: "inside" | "outside"): Anchor {
  const n = polygon.length;
  let area = 0;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % n] ?? a;
    area += a.x * b.y - b.x * a.y;
  });
  // To the right means clockwise on the plan from inside, and the other way from outside.
  const forward = area > 0 === (seen === "inside");
  const first = polygon.slice(0, 1);
  const path = forward ? polygon : [...first, ...polygon.slice(1).reverse()];
  const edges: { a: Vec2; dx: number; dy: number; length: number; offset: number }[] = [];
  let run = 0;
  path.forEach((a, i) => {
    const b = path[(i + 1) % n] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return;
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    edges.push({ a, dx, dy, length, offset: run - (a.x * dx + a.y * dy) });
    run += length;
  });
  return (p, normal) => {
    const flat = Math.hypot(normal.x, normal.y);
    if (flat === 0) return 0;
    let best = 0;
    let bestScore = Infinity;
    for (const e of edges) {
      const aligned = (normal.y * e.dx - normal.x * e.dy) / flat;
      if (aligned < 0.999) continue;
      const rx = p.x - e.a.x;
      const ry = p.y - e.a.y;
      const s = Math.min(e.length, Math.max(0, rx * e.dx + ry * e.dy));
      const score = Math.hypot(rx - s * e.dx, ry - s * e.dy);
      if (score < bestScore) {
        bestScore = score;
        best = e.offset;
      }
    }
    return best;
  };
}

/**
 * 1 when (b - a) x (c - a), computed with the plan numbers, points out of the piece; -1 when it
 * points in. Needs a closed mesh: ask the whole piece, not a part cut from it.
 */
export function orientationOf(mesh: SolidMesh): 1 | -1 {
  const o = at(mesh, 0);
  let volume = 0;
  let size = 0;
  for (let c = 0; c + 2 < mesh.indices.length; c += 3) {
    const a = minus(at(mesh, c), o);
    const n = cross(a, minus(at(mesh, c + 1), o));
    const d = minus(at(mesh, c + 2), o);
    const part = n.x * d.x + n.y * d.y + n.z * d.z;
    volume += part;
    size += Math.abs(part);
  }
  return volume < -1e-9 * size ? -1 : 1;
}

export interface FaceLook {
  readonly material: Pick<Material, "texture">;
  readonly finish?: Pick<Finish, "rotation"> | undefined;
}

/**
 * One uv pair per triangle corner, in the order of `indices` (two faces that share a vertex do
 * not share its uv, so the caller draws the mesh without an index).
 */
export function faceUvs(
  mesh: SolidMesh,
  look: (group: SolidMesh["groups"][number]) => FaceLook,
  options: {
    readonly anchor?: Anchor;
    readonly orientation?: 1 | -1;
    /** Height of the finished floor: the first course starts there. */
    readonly floor?: number;
  } = {},
): Float32Array {
  const out = new Float32Array(mesh.indices.length * 2);
  const sign = options.orientation ?? orientationOf(mesh);
  for (const group of mesh.groups) {
    const { material, finish } = look(group);
    for (let c = group.start; c + 2 < group.start + group.count; c += 3) {
      const corners = [at(mesh, c), at(mesh, c + 1), at(mesh, c + 2)] as const;
      const n = cross(minus(corners[1], corners[0]), minus(corners[2], corners[0]));
      const normal = { x: n.x * sign, y: n.y * sign, z: n.z * sign };
      // The centre decides the edge of the outline, so the three corners always agree.
      const centre = {
        x: (corners[0].x + corners[1].x + corners[2].x) / 3,
        y: (corners[0].y + corners[1].y + corners[2].y) / 3,
        z: (corners[0].z + corners[1].z + corners[2].z) / 3,
      };
      const shift = options.anchor?.(centre, normal) ?? 0;
      corners.forEach((p, k) => {
        const over = { ...p, z: p.z - (options.floor ?? 0) };
        out.set(uvFor(over, normal, finish, material, shift), (c + k) * 2);
      });
    }
  }
  return out;
}

function at(mesh: SolidMesh, corner: number): Vec3 {
  const i = (mesh.indices[corner] ?? 0) * 3;
  const p = mesh.positions;
  return { x: p[i] ?? 0, y: p[i + 1] ?? 0, z: p[i + 2] ?? 0 };
}
function minus(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
