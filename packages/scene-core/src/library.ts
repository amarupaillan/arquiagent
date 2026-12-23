import type { Equipment } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import type { Shape, Solid } from "./types.ts";

/** Size of a 3D file as it comes, in its own axes (glTF: Y up, front towards +Z) and units. */
export interface ModelBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

/** A file that can stand in for the drawn piece. */
export interface LibraryModel {
  readonly url: string;
  readonly bounds: ModelBounds;
}

export interface PlacedModel {
  /** The piece whose drawn solids it replaces. */
  readonly entity: string;
  readonly url: string;
  /** Column-major 4×4, from the axes of the file to three.js (metres, Y up): `matrix.fromArray`. */
  readonly matrix: readonly number[];
}

/**
 * Which 3D file goes in which piece of the plan, and where. The size is always the one in the plan:
 * the file is stretched to it, so a file in millimetres or with another origin also fits.
 *
 * `solids` are the ones the viewer already has: they know the floor and the ceiling of the room, so
 * the file stands where the drawn piece does. A piece without solids (another phase) gets no file.
 */
export function placeModels(
  plan: Pick<PlanDoc, "equipment">,
  solids: readonly Solid[],
  models: ReadonlyMap<string, LibraryModel>,
): PlacedModel[] {
  const base = new Map<string, number>();
  for (const solid of solids) {
    if (solid.entity_type !== "equipment") continue;
    base.set(solid.entity, Math.min(base.get(solid.entity) ?? Infinity, lowest(solid.shape)));
  }
  return Object.values(plan.equipment).flatMap((piece) => {
    const model = piece.catalog_id === undefined ? undefined : models.get(piece.catalog_id);
    const z = base.get(piece.id);
    if (model === undefined || z === undefined) return [];
    const matrix = fit(piece, z, model.bounds);
    return matrix === undefined ? [] : [{ entity: piece.id, url: model.url, matrix }];
  });
}

/** Size of a file in millimetres, when it is in metres as glTF says. */
export function modelSize({ min, max }: ModelBounds): { w: number; d: number; h: number } {
  const mm = (axis: 0 | 1 | 2): number => Math.round((max[axis] - min[axis]) * 1000);
  return { w: mm(0), d: mm(2), h: mm(1) };
}

function lowest(shape: Shape): number {
  if (shape.kind === "group") return Math.min(...shape.shapes.map(lowest));
  if (shape.kind === "prism") return shape.z0;
  if (shape.kind === "extrusion") {
    return Math.min(shape.from.z, shape.to.z) + Math.min(...shape.section.map((p) => p.z));
  }
  return Math.min(shape.from.z - upright(shape), shape.to.z - upright(shape));
}
/** A lying tube goes down by its radius; a standing one does not. */
const upright = (tube: Extract<Shape, { kind: "tube" }>): number =>
  tube.from.x === tube.to.x && tube.from.y === tube.to.y ? 0 : Math.max(tube.r0, tube.r1);

function fit(
  piece: Pick<Equipment, "footprint" | "height" | "position" | "rotation">,
  z: number,
  { min, max }: ModelBounds,
): number[] | undefined {
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const;
  if (!size.every((side) => Number.isFinite(side) && side > 0)) return undefined;
  const { w, d } = piece.footprint;
  // A file drawn sideways: its sides match the piece better after a quarter of a turn.
  const off = (a: number, b: number): number => Math.abs(Math.log((a / b) * (d / w)));
  const sideways = off(size[2], size[0]) + 0.05 < off(size[0], size[2]);
  const [along, across] = sideways ? [size[2], size[0]] : [size[0], size[2]];
  const sx = w / 1000 / along;
  const sz = d / 1000 / across;
  const sy = piece.height === undefined ? Math.sqrt(sx * sz) : piece.height / 1000 / size[1];

  const angle = (piece.rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  // Where the width and the depth of the piece point, in three.js axes (z is the y of the plan).
  const wide = [c * sx, s * sx] as const;
  const deep = [-s * sz, c * sz] as const;
  // A quarter of a turn: the x of the file is the depth, and its z the width the other way.
  const x = sideways ? ([-deep[0], -deep[1]] as const) : wide;
  const zz = sideways ? wide : deep;
  const middle = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2] as const;
  return [
    ...[x[0], 0, x[1], 0],
    ...[0, sy, 0, 0],
    ...[zz[0], 0, zz[1], 0],
    piece.position.x / 1000 - x[0] * middle[0] - zz[0] * middle[1],
    z / 1000 - sy * min[1],
    piece.position.y / 1000 - x[1] * middle[0] - zz[1] * middle[1],
    1,
  ];
}
