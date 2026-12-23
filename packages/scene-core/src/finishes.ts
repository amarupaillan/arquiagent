import { finishMaterial, materialOf, usualMaterial } from "./materials.ts";
import type { Finish, Material, SceneDoc } from "./scene.ts";
import type { FaceName, Solid, SolidMesh, Vec3 } from "./types.ts";

export interface FinishContext {
  /** Spaces that a face looks into, the main one first. */
  readonly spacesOf?: (solid: Solid, face: FaceName) => readonly string[];
  /** Opening that owns this reveal (`SolidMesh.groups[].cut`). */
  readonly cut?: string | undefined;
  /** It looks out of the building: a finish for the walls of every space does not reach it. */
  readonly outside?: boolean;
}

export interface ResolvedFinish {
  readonly material: Material;
  /** The choice of the person. With `up_to_z`, above it goes `baseMaterial(solid)`. */
  readonly finish?: Finish;
  /** Nobody chose this: it is only the default look. */
  readonly assumed: boolean;
  /** What the person put it on: the key of `scene.materials` that won. */
  readonly target?: string;
}

/** What keeps its own look when a whole piece takes a finish: a copper sink has no copper glass. */
const KEEPS_LOOK = new Set(["glass", "rubber", "burner"]);
const KEEPS_PART = /\/(?:faucet|tap|knob|gasket)/;

/** "e2/bowl_1_left", "e2/bowl_1", "e2/bowl": a part answers to the name of its group. */
export function partNames(id: string): string[] {
  const cut = id.indexOf("/");
  if (cut < 0) return [id];
  const names = [id];
  for (let at = id.lastIndexOf("_"); at > cut; at = id.lastIndexOf("_", at - 1)) {
    names.push(id.slice(0, at));
  }
  return names;
}

/**
 * Exact face > part > group of parts > whole piece > material of the part in the plan > space > every
 * space > default look. The first one that is chosen wins.
 */
export function resolveFinish(
  scene: Pick<SceneDoc, "materials">,
  solid: Solid,
  face: FaceName,
  ctx: FinishContext = {},
): ResolvedFinish {
  const whole = solid.id !== solid.entity;
  const keeps = whole && (KEEPS_LOOK.has(solid.look) || KEEPS_PART.test(solid.id));
  const targets = [
    ...(face === "reveal" && ctx.cut ? [`${ctx.cut}:reveal`] : []),
    `${solid.id}:${face}`,
    `${solid.entity}:${face}`,
    ...partNames(solid.id),
    ...(keeps ? [] : [solid.entity]),
  ];
  const chosen = finishAt(scene, targets);
  if (chosen) return chosen;
  const own = materialOf(solid.material ?? "");
  if (own) return { material: own, assumed: false };
  const slot = spaceSlot(solid, face);
  const around: string[] = [];
  if (slot) {
    for (const space of ctx.spacesOf?.(solid, face) ?? []) around.push(`${space}:${slot}`);
    if (!ctx.outside) around.push(`*:${slot}`);
  }
  return finishAt(scene, around) ?? { material: baseMaterial(solid), assumed: true };
}

function finishAt(
  scene: Pick<SceneDoc, "materials">,
  targets: readonly string[],
): ResolvedFinish | undefined {
  for (const target of targets) {
    const finish = Object.hasOwn(scene.materials, target) ? scene.materials[target] : undefined;
    const material = finish && finishMaterial(finish);
    if (material) return { material, finish, assumed: false, target };
  }
  return undefined;
}

/** What a solid is made of under its finishes. A material that nobody knows yet is its usual look. */
export const baseMaterial = (solid: Solid): Material =>
  materialOf(solid.material ?? "") ?? usualMaterial(solid);

function spaceSlot(solid: Solid, face: FaceName): "walls" | "floor" | "ceiling" | undefined {
  if (solid.entity_type === "wall" && face !== "top" && face !== "bottom") return "walls";
  if (solid.entity_type === "floor" && face === "top") return "floor";
  if (solid.entity_type === "ceiling" && face === "bottom") return "ceiling";
  return undefined;
}

type Group = SolidMesh["groups"][number];

/** Closer to the plane than this counts as on it: no slivers. */
const ON_PLANE_MM = 1e-6;

/**
 * Cuts the triangles at a height, for a finish with `up_to_z`: `below` takes the finish and
 * `above` the default look. Groups that `applies` turns down stay whole in `below`. The parts are
 * open, so ask `orientationOf` the original mesh and pass it to `faceUvs`.
 */
export const splitAtHeight = (
  mesh: SolidMesh,
  z: number,
  applies?: (group: Group) => boolean,
): { below: SolidMesh; above: SolidMesh } => splitMesh(mesh, (p) => p.z - z, applies);

/** The same with any plane: `beyond` is the distance to it, and it is positive on the `above` side. */
export function splitMesh(
  mesh: SolidMesh,
  beyond: (p: Vec3) => number,
  applies: (group: Group) => boolean = () => true,
): { below: SolidMesh; above: SolidMesh } {
  const positions = Array.from(mesh.positions);
  const crossings = new Map<string, number>();
  const height = (i: number): number => {
    const d = beyond({
      x: positions[i * 3] ?? 0,
      y: positions[i * 3 + 1] ?? 0,
      z: positions[i * 3 + 2] ?? 0,
    });
    return Math.abs(d) <= ON_PLANE_MM ? 0 : d;
  };
  /** Vertex where an edge meets the plane. The same one for the two triangles that share it. */
  const crossing = (a: number, b: number): number => {
    const [i, j] = a < b ? [a, b] : [b, a];
    const key = `${i} ${j}`;
    const known = crossings.get(key);
    if (known !== undefined) return known;
    const t = height(i) / (height(i) - height(j));
    const read = (v: number, k: number) => positions[v * 3 + k] ?? 0;
    const made = positions.length / 3;
    positions.push(
      read(i, 0) + (read(j, 0) - read(i, 0)) * t,
      read(i, 1) + (read(j, 1) - read(i, 1)) * t,
      read(i, 2) + (read(j, 2) - read(i, 2)) * t,
    );
    crossings.set(key, made);
    return made;
  };

  const parts = { below: newPart(), above: newPart() };
  for (const group of mesh.groups) {
    const cut = applies(group);
    const from = { below: parts.below.indices.length, above: parts.above.indices.length };
    for (let c = group.start; c + 2 < group.start + group.count; c += 3) {
      const triangle = [mesh.indices[c] ?? 0, mesh.indices[c + 1] ?? 0, mesh.indices[c + 2] ?? 0];
      const heights = triangle.map(height);
      if (!cut || heights.every((h) => h <= 0)) parts.below.indices.push(...triangle);
      else if (heights.every((h) => h >= 0)) parts.above.indices.push(...triangle);
      else {
        const low: number[] = [];
        const high: number[] = [];
        triangle.forEach((vertex, k) => {
          const next = triangle[(k + 1) % 3] ?? 0;
          const [h, n] = [heights[k] ?? 0, heights[(k + 1) % 3] ?? 0];
          if (h <= 0) low.push(vertex);
          if (h >= 0) high.push(vertex);
          if (h * n < 0) {
            const middle = crossing(vertex, next);
            low.push(middle);
            high.push(middle);
          }
        });
        fan(low, parts.below.indices);
        fan(high, parts.above.indices);
      }
    }
    for (const side of ["below", "above"] as const) {
      const count = parts[side].indices.length - from[side];
      if (count > 0) parts[side].groups.push({ ...group, start: from[side], count });
    }
  }
  const shared = Float64Array.from(positions);
  const build = (part: ReturnType<typeof newPart>): SolidMesh => ({
    id: mesh.id,
    positions: shared,
    indices: Uint32Array.from(part.indices),
    groups: part.groups,
  });
  return { below: build(parts.below), above: build(parts.above) };
}

const newPart = (): { indices: number[]; groups: Group[] } => ({ indices: [], groups: [] });

function fan(polygon: readonly number[], out: number[]): void {
  const [first, ...rest] = polygon;
  if (first === undefined) return;
  for (let i = 0; i + 1 < rest.length; i += 1) out.push(first, rest[i] ?? 0, rest[i + 1] ?? 0);
}
