import type { FloorZone } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { baseMaterial, resolveFinish, splitAtHeight, splitMesh } from "./finishes.ts";
import { finishMaterial } from "./materials.ts";
import { meshSolid } from "./mesh.ts";
import type { Finish, Material, SceneDoc } from "./scene.ts";
import { zonesOf } from "./plan-scene.ts";
import {
  type SpaceInfo,
  spacesOf,
  spacesOfFloor,
  type Stretch,
  wallSpaces,
  wallStretches,
} from "./solids.ts";
import type { FaceName, Phase, Solid, SolidMesh, Vec2 } from "./types.ts";
import { type Anchor, faceUvs, orientationOf, perimeterAnchor } from "./uv.ts";

/**
 * A piece of surface with one finish, ready to draw: what the viewer and the photo both use. In
 * glTF axes: metres, x right, y UP, z towards the bottom of the plan. No index: three corners per
 * triangle, facing out.
 */
export interface Patch {
  readonly solid: Solid;
  readonly face: FaceName;
  /** Opening that owns this reveal. */
  readonly cut?: string;
  readonly material: Material;
  /** Nobody chose this finish. */
  readonly assumed: boolean;
  /** What the finish was put on. Missing: nobody put one. */
  readonly target?: string;
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly uv: Float32Array;
}

/** What finishes need to know about the plan around each piece. */
export interface PatchContext {
  readonly spaces: ReadonlyMap<string, SpaceInfo>;
  readonly walls: ReadonlyMap<string, readonly string[]>;
  readonly stretches: ReadonlyMap<string, readonly Stretch[]>;
  readonly anchors: Map<string, Anchor>;
  /** Areas of floor with a finish of their own, the last one drawn first: it goes on top. */
  readonly zones: readonly FloorZone[];
}

export function patchContext(plan: PlanDoc, phase: Phase = "design"): PatchContext {
  return {
    spaces: new Map(spacesOf(plan, phase).map((s) => [s.id, s])),
    walls: wallSpaces(plan, phase),
    stretches: wallStretches(plan, phase),
    anchors: new Map(),
    zones: zonesOf(plan).reverse(),
  };
}

/** Spaces that a face looks into. Floors and ceilings are named after theirs. */
export function spacesSeenBy(ctx: PatchContext, solid: Solid, face: FaceName): readonly string[] {
  if (solid.entity_type === "wall") {
    if (face === "left" || face === "right") return ctx.walls.get(`${solid.id}:${face}`) ?? [];
    // The end of a wall that shows (a step, a stub) goes on with the finish of its sides.
    const sides = ["left", "right"].flatMap((side) => ctx.walls.get(`${solid.id}:${side}`) ?? []);
    return new Set(sides).size === 1 ? sides : [];
  }
  if (solid.entity_type === "floor") {
    // A raised part of the floor goes with the finish of its space.
    const [corner] = solid.shape.kind === "prism" ? solid.shape.footprint : [];
    return ctx.spaces.has(solid.entity) || corner === undefined
      ? [solid.entity]
      : spacesOfFloor([...ctx.spaces.values()], solid);
  }
  if (solid.entity_type !== "ceiling") return [];
  return [...ctx.spaces.values()]
    .filter((s) => s.ceilings.includes(solid.entity) || s.id === solid.entity)
    .map((s) => s.id);
}

/** A face of a wall that no space sees. Without any closed space there is no inside to speak of. */
function looksOut(
  ctx: PatchContext,
  solid: Solid,
  face: FaceName,
  seen: readonly string[],
): boolean {
  if (solid.entity_type !== "wall" || ctx.spaces.size === 0 || seen.length > 0) return false;
  if (face === "left" || face === "right") return true;
  // The end of a wall between two rooms belongs to neither, but it is inside.
  return ["left", "right"].every((side) => !ctx.walls.get(`${solid.id}:${side}`)?.length);
}

export function solidPatches(solid: Solid, scene: SceneDoc, ctx: PatchContext): Patch[] {
  const mesh = meshSolid(solid);
  const orientation = orientationOf(mesh);
  const pieces = mesh.groups.flatMap((group) => {
    const only: SolidMesh = { ...mesh, groups: [group] };
    if (solid.entity_type === "floor" && group.face !== "bottom" && ctx.zones.length > 0) {
      return byDirection(only).flatMap((part) => byZone(ctx, solid, group.face, part));
    }
    return bySpace(ctx, solid, group.face, only);
  });
  return pieces.flatMap(({ only, seen, zone }): Patch[] => {
    const group = only.groups[0];
    if (group === undefined) return [];
    const own = zone && finishMaterial(zone.finish);
    const usual = resolveFinish(scene, solid, group.face, {
      spacesOf: () => seen,
      cut: group.cut,
      outside: looksOut(ctx, solid, group.face, seen),
    });
    // What was chosen for that step or platform itself says more than the area it is in.
    const chosen =
      isRaised(ctx, solid) &&
      [":", "/"].some((s) => `${usual.target}:`.startsWith(`${solid.entity}${s}`));
    const found =
      zone && own && !chosen
        ? { material: own, finish: zone.finish, assumed: false, target: zone.id }
        : usual;
    const floor = (seen[0] === undefined ? undefined : ctx.spaces.get(seen[0])?.floor_z) ?? 0;
    const base = {
      solid,
      face: group.face,
      ...(group.cut === undefined ? {} : { cut: group.cut }),
    };
    const target = found.target === undefined ? {} : { target: found.target };
    const make = (
      part: SolidMesh,
      material: Material,
      finish: Finish | undefined,
      assumed: boolean,
    ): Patch[] => {
      const own = part.groups[0];
      if (own === undefined || own.count === 0) return [];
      const anchor = anchorOf(ctx, seen[0]);
      const uv = faceUvs(part, () => ({ material, finish }), {
        orientation,
        floor,
        ...(anchor === undefined ? {} : { anchor }),
      });
      return [
        {
          ...base,
          material,
          assumed,
          ...(assumed ? {} : target),
          ...corners(part, own.start, own.count),
          uv: uv.slice(own.start * 2, (own.start + own.count) * 2),
        },
      ];
    };
    const top = found.finish?.up_to_z;
    if (top === undefined || group.face === "top" || group.face === "bottom") {
      return make(only, found.material, found.finish, found.assumed);
    }
    const { below, above } = splitAtHeight(only, floor + top);
    return [
      ...make(below, found.material, found.finish, found.assumed),
      ...make(above, baseMaterial(solid), undefined, true),
    ];
  });
}

interface Piece {
  readonly only: SolidMesh;
  readonly seen: readonly string[];
  readonly zone?: FloorZone;
}

/** A part of the floor at another height: it is not the floor of a space, it stands on it. */
const isRaised = (ctx: PatchContext, solid: Solid): boolean =>
  solid.entity_type === "floor" && !ctx.spaces.has(solid.entity);

/** How far into the solid a side is looked at: the edge of a step is often the edge of a zone. */
const INSIDE_MM = 5;

interface Turned {
  readonly mesh: SolidMesh;
  /** From a point of a side to one inside the solid. */
  readonly inward: Vec2;
}

/** A group in pieces that look the same way: a side has to be cut knowing where its solid is. */
function byDirection(whole: SolidMesh): Turned[] {
  const [group] = whole.groups;
  if (group === undefined) return [];
  const at = (corner: number, axis: number): number =>
    whole.positions[(whole.indices[corner] as number) * 3 + axis] as number;
  const found = new Map<string, { inward: Vec2; indices: number[] }>();
  for (let c = group.start; c + 2 < group.start + group.count; c += 3) {
    const [ax, ay, az] = [0, 1, 2].map((k) => at(c + 1, k) - at(c, k)) as [number, number, number];
    const [bx, by, bz] = [0, 1, 2].map((k) => at(c + 2, k) - at(c, k)) as [number, number, number];
    const n = { x: ay * bz - az * by, y: az * bx - ax * bz, z: ax * by - ay * bx };
    const flat = Math.hypot(n.x, n.y);
    // Plan axes are left-handed: this product points into the solid.
    const upright = flat > Math.abs(n.z);
    const inward = upright
      ? { x: (n.x / flat) * INSIDE_MM, y: (n.y / flat) * INSIDE_MM }
      : { x: 0, y: 0 };
    const key = `${inward.x.toFixed(2)} ${inward.y.toFixed(2)}`;
    const one = found.get(key) ?? { inward, indices: [] };
    one.indices.push(...whole.indices.subarray(c, c + 3));
    found.set(key, one);
  }
  return [...found.values()].map(({ inward, indices }) => ({
    inward,
    mesh: {
      ...whole,
      indices: Uint32Array.from(indices),
      groups: [{ ...group, start: 0, count: indices.length }],
    },
  }));
}

/** A floor, with the areas that have their own finish cut out of it. */
function byZone(ctx: PatchContext, solid: Solid, face: FaceName, turned: Turned): Piece[] {
  const { mesh: whole, inward } = turned;
  const seen = spacesSeenBy(ctx, solid, face);
  const out: Piece[] = [];
  let rest = [whole];
  for (const zone of ctx.zones) {
    const left: SolidMesh[] = [];
    for (const part of rest) {
      let inner = part;
      for (const beyond of outsideOf(zone.polygon)) {
        const { below, above } = splitMesh(inner, (p) =>
          beyond({ x: p.x + inward.x, y: p.y + inward.y }),
        );
        if (above.groups.length > 0) left.push(above);
        inner = below;
        if (inner.groups.length === 0) break;
      }
      if (inner.groups.length > 0) out.push({ only: inner, seen, zone });
    }
    rest = left;
  }
  return [...rest.map((only): Piece => ({ only, seen })), ...out];
}

/** One function for each side of a convex outline: how far out of it a point is. */
function outsideOf(polygon: readonly Vec2[]): ((p: Vec2) => number)[] {
  const next = (i: number): Vec2 => polygon[(i + 1) % polygon.length] as Vec2;
  const area = polygon.reduce((sum, p, i) => sum + p.x * next(i).y - next(i).x * p.y, 0);
  const turn = Math.sign(area) || 1;
  return polygon.map((a, i) => {
    const b = next(i);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return (p) => (turn * ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x))) / length;
  });
}

/** A face that runs past several spaces, cut where one ends and the next begins. */
function bySpace(ctx: PatchContext, solid: Solid, face: FaceName, whole: SolidMesh): Piece[] {
  const seen = spacesSeenBy(ctx, solid, face);
  const axis = solid.shape.kind === "prism" ? solid.shape.axis : undefined;
  if (seen.length < 2 || axis === undefined) return [{ only: whole, seen }];
  const length = Math.hypot(axis.b.x - axis.a.x, axis.b.y - axis.a.y);
  const dir = { x: (axis.b.x - axis.a.x) / length, y: (axis.b.y - axis.a.y) / length };
  const out: Piece[] = [];
  let rest = whole;
  const stretches = ctx.stretches.get(`${solid.id}:${face}`) ?? [];
  stretches.forEach((stretch, i) => {
    const next = stretches[i + 1];
    if (next?.space === stretch.space) return;
    if (next === undefined) return out.push({ only: rest, seen: [stretch.space] });
    // The end of the partition between them hides the seam.
    const end = (stretch.s1 + next.s0) / 2;
    const { below, above } = splitMesh(
      rest,
      (p) => (p.x - axis.a.x) * dir.x + (p.y - axis.a.y) * dir.y - end,
    );
    out.push({ only: below, seen: [stretch.space] });
    rest = above;
  });
  return out;
}

/** Tiles go round the corners of the space without a cut. */
function anchorOf(ctx: PatchContext, id: string | undefined): Anchor | undefined {
  if (id === undefined) return undefined;
  const known = ctx.anchors.get(id);
  if (known !== undefined) return known;
  const inside = ctx.spaces.get(id)?.inside;
  if (inside === undefined) return undefined;
  const anchor = perimeterAnchor(inside, "inside");
  ctx.anchors.set(id, anchor);
  return anchor;
}

/** Neighbours that turn less than this are one curved surface; more is an edge. */
const CREASE = Math.cos((30 * Math.PI) / 180);

function corners(
  mesh: SolidMesh,
  start: number,
  count: number,
): { position: Float32Array; normal: Float32Array } {
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  for (let c = 0; c < count; c += 1) {
    const i = (mesh.indices[start + c] as number) * 3;
    position[c * 3] = (mesh.positions[i] as number) / 1000;
    position[c * 3 + 1] = (mesh.positions[i + 2] as number) / 1000;
    position[c * 3 + 2] = (mesh.positions[i + 1] as number) / 1000;
  }
  /** Normal of each triangle, as long as its area, and the triangles around each vertex. */
  const faces: Triple[] = [];
  const around = new Map<number, number[]>();
  for (let c = 0; c + 2 < count; c += 3) {
    const p = (k: number, axis: number): number => position[(c + k) * 3 + axis] as number;
    const [ax, ay, az] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2)];
    const [bx, by, bz] = [p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
    const face = faces.push([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]) - 1;
    for (let k = 0; k < 3; k += 1) {
      const vertex = mesh.indices[start + c + k] as number;
      const list = around.get(vertex);
      if (list === undefined) around.set(vertex, [face]);
      else list.push(face);
    }
  }
  const units = faces.map(unit);
  for (let c = 0; c < count; c += 1) {
    const own = units[Math.floor(c / 3)] as Triple;
    const sum: [number, number, number] = [0, 0, 0];
    for (const other of around.get(mesh.indices[start + c] as number) ?? []) {
      const u = units[other] as Triple;
      if (own[0] * u[0] + own[1] * u[1] + own[2] * u[2] < CREASE) continue;
      const n = faces[other] as Triple;
      sum[0] += n[0];
      sum[1] += n[1];
      sum[2] += n[2];
    }
    normal.set(Math.hypot(...sum) > 0 ? unit(sum) : own, c * 3);
  }
  return { position, normal };
}

type Triple = readonly [number, number, number];

function unit(n: Triple): Triple {
  const length = Math.hypot(...n) || 1;
  return [n[0] / length, n[1] / length, n[2] / length];
}
