import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  drawPattern,
  heightAt,
  insidePolygon,
  type Material,
  meshSolid,
  patchContext,
  type Phase,
  planSolids,
  type SceneDoc,
  segmentDistance,
  type Solid,
  solidPatches,
  type SpaceInfo,
  spacesOf,
  type Vec2,
} from "@arquiagent/scene-core";

import type {
  AreaLight,
  Rect,
  RenderMaterial,
  RenderScene,
  RenderTexture,
  Rgb,
  Sun,
  Xyz,
} from "./types.ts";

interface PlanPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PlanPhotoOptions {
  /** From where, in plan axes and millimetres: what `Viewer.view().camera` gives. */
  readonly camera: { position: PlanPoint; target: PlanPoint; fov_deg: number };
  readonly phase?: Phase;
  /** Pixels of one repeat of a finish. */
  readonly textureSize?: number;
}

/** Side of a ceiling panel and the distance between two of them, mm. */
const PANEL = 600;
const APART = 2000;
/** More lights only add noise. The space of the camera goes first. */
const MOST_PANELS = 16;
const WARM: Rgb = [10.4, 10, 9.3];

const metres = (p: PlanPoint): Xyz => [p.x / 1000, p.z / 1000, p.y / 1000];

/**
 * The scene of a draft photo from the plan: the same surfaces and finishes the viewer draws, with
 * ceiling panels and daylight through the windows. Lights are decoration: the plan has none, and
 * nobody has said where north is.
 */
export function planPhoto(plan: PlanDoc, scene: SceneDoc, options: PlanPhotoOptions): RenderScene {
  const { camera, phase = "design", textureSize = 1024 } = options;
  const { solids } = planSolids(plan, { phase });
  const context = patchContext(plan, phase);
  const patches = solids.flatMap((solid) => solidPatches(solid, scene, context));

  const materials: RenderMaterial[] = [];
  const known = new Map<string, number>();
  const indexOf = (material: Material): number => {
    const found = known.get(material.key);
    if (found !== undefined) return found;
    known.set(material.key, materials.length);
    return materials.push(paint(material, textureSize)) - 1;
  };
  const corners = patches.reduce((sum, p) => sum + p.position.length / 3, 0);
  const positions = new Float32Array(corners * 3);
  const uvs = new Float32Array(corners * 2);
  const material = new Uint32Array(corners / 3);
  let at = 0;
  for (const patch of patches) {
    const count = patch.position.length / 3;
    positions.set(patch.position, at * 3);
    uvs.set(patch.uv, at * 2);
    material.fill(indexOf(patch.material), at / 3, (at + count) / 3);
    at += count;
  }

  const spaces = spacesOf(plan, phase);
  const windows = outsideHoles(solids, spaces);
  const sun = sunThrough(windows);
  return {
    triangles: { positions, uvs, material },
    materials,
    lights: ceilingPanels(solids, spaces, camera.position),
    sky: { zenith: [4.2, 5.4, 7.4], horizon: [9.6, 10, 10.4], ground: [5, 5, 4.6] },
    ...(sun === undefined ? {} : { sun }),
    portals: windows.map((w) => w.rect),
    camera: {
      position: metres(camera.position),
      target: metres(camera.target),
      fov_deg: camera.fov_deg,
    },
  };
}

function paint(material: Material, size: number): RenderMaterial {
  const base = {
    metalness: material.metalness,
    ...(material.opacity === undefined ? {} : { opacity: material.opacity }),
  };
  if (material.texture === undefined) {
    return { ...base, color: material.color, roughness: material.roughness };
  }
  const image = drawPattern(material, size);
  const { width, height } = image;
  const rows = (data: Uint8ClampedArray): Uint8Array => upsideDown(data, width, height);
  // glTF packs roughness in the green byte; the photo reads the first one.
  const roughness = image.roughness && rows(image.roughness).filter((_, i) => i % 4 === 1);
  const texture: RenderTexture = {
    width,
    height,
    rgba: rows(image.color),
    ...(roughness ? { roughness } : {}),
    ...(image.normal ? { normal: rows(image.normal) } : {}),
  };
  // The drawing is already the finish, not a tint.
  return { ...base, color: [1, 1, 1], roughness: roughness ? 1 : material.roughness, texture };
}

/** Row 0 of a drawing is its top; row 0 of a texture is v = 0, its bottom. */
function upsideDown(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y += 1) {
    out.set(data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
  }
  return out;
}

interface Hole {
  readonly rect: Rect;
  readonly out: Vec2;
  readonly area: number;
}

/** Windows and passes that look outside: one side is a space and the other is none. */
function outsideHoles(solids: readonly Solid[], spaces: readonly SpaceInfo[]): Hole[] {
  // A closed door lets no light in, and neither does whatever fills the hole without being glass.
  const shut = new Set(solids.filter((s) => /\/leaf/.test(s.id)).map((s) => s.entity));
  const indoors = (p: Vec2): boolean => spaces.some((s) => insidePolygon(p, s.inside));
  return solids.flatMap(({ shape }): Hole[] => {
    if (shape.kind !== "prism" || shape.axis === undefined) return [];
    const { a, b, thickness } = shape.axis;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    return (shape.cuts ?? []).flatMap((cut): Hole[] => {
      if (shut.has(cut.id)) return [];
      const s = (cut.s0 + cut.s1) / 2;
      const middle = { x: a.x + dir.x * s, y: a.y + dir.y * s };
      const beside = (d: number): Vec2 => ({ x: middle.x - dir.y * d, y: middle.y + dir.x * d });
      const reach = thickness / 2 + 100;
      const [one, other] = [indoors(beside(reach)), indoors(beside(-reach))];
      if (one === other) return [];
      const [w, h] = [cut.s1 - cut.s0, cut.z1 - cut.z0];
      return [
        {
          rect: {
            center: metres({ ...middle, z: (cut.z0 + cut.z1) / 2 }),
            u: [(dir.x * w) / 1000, 0, (dir.y * w) / 1000],
            v: [0, h / 1000, 0],
          },
          out: one ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x },
          area: w * h,
        },
      ];
    });
  });
}

/** Mid-morning sun, coming in sideways through the biggest hole. */
function sunThrough(holes: readonly Hole[]): Sun | undefined {
  const biggest = [...holes].sort((p, q) => q.area - p.area)[0];
  if (biggest === undefined) return undefined;
  const { x, y } = biggest.out;
  const aside = 0.55;
  const direction: Xyz = [x - y * aside, 0.95, y + x * aside];
  return { direction, irradiance: [17, 15.4, 12.6], radius_deg: 0.5 };
}

/** A grid of panels under each ceiling, away from the walls, hoods, ducts and soffits. */
function ceilingPanels(
  solids: readonly Solid[],
  spaces: readonly SpaceInfo[],
  eye: Vec2,
): AreaLight[] {
  const obstacles = solids
    .filter((s) => ["equipment", "element", "soffit"].includes(s.entity_type))
    .map(boxOf);
  const ceilings = solids.filter((s) => s.entity_type === "ceiling");
  const here = (s: SpaceInfo): number => (insidePolygon(eye, s.inside) ? 0 : 1);
  return [...spaces]
    .sort((p, q) => here(p) - here(q))
    .flatMap((space) => {
      const hung = (p: Vec2, half: number): number | undefined => {
        const heights = [
          p,
          ...[-half, half].flatMap((x) => [-half, half].map((y) => ({ x: p.x + x, y: p.y + y }))),
        ].map((q) => seenFrom(ceilings, q) ?? space.floor_z + space.height);
        const [low, high] = [Math.min(...heights), Math.max(...heights)];
        // Not across the step between two ceilings.
        return high - low > half ? undefined : low - 15;
      };
      const free = (p: Vec2, half: number, z = hung(p, half)): boolean =>
        z !== undefined &&
        insidePolygon(p, space.inside) &&
        space.inside.every((from, i) => {
          const to = space.inside[(i + 1) % space.inside.length] as Vec2;
          return segmentDistance(p, from, to) > half * Math.SQRT2;
        }) &&
        !obstacles.some(
          (o) =>
            o.z1 > z - 300 &&
            p.x > o.x0 - half &&
            p.x < o.x1 + half &&
            p.y > o.y0 - half &&
            p.y < o.y1 + half,
        );
      const spots = [PANEL, PANEL / 2, PANEL / 4].map((size) => ({
        size,
        at: grid(space.inside).filter((p) => free(p, size / 2)),
      }));
      const { size, at } = spots.find((s) => s.at.length > 0) ?? { size: 0, at: [] };
      const side = size / 1000;
      return at.map((p): AreaLight => ({
        center: metres({ ...p, z: hung(p, size / 2) as number }),
        u: [side, 0, 0],
        v: [0, 0, side],
        radiance: WARM,
      }));
    })
    .slice(0, MOST_PANELS);
}

/** Underside of the ceiling that is seen from under a point: the lowest one there. */
function seenFrom(ceilings: readonly Solid[], p: Vec2): number | undefined {
  const heights = ceilings.flatMap(({ shape }) =>
    shape.kind === "prism" && insidePolygon(p, shape.footprint)
      ? [shape.bottom === undefined ? shape.z0 : heightAt(shape.bottom, p)]
      : [],
  );
  return heights.length === 0 ? undefined : Math.min(...heights);
}

/** Points about `APART` from each other, centred in the outline. */
function grid(outline: readonly Vec2[]): Vec2[] {
  const along = (values: readonly number[]): number[] => {
    const [from, to] = [Math.min(...values), Math.max(...values)];
    const count = Math.max(1, Math.round((to - from) / APART));
    return Array.from({ length: count }, (_, i) => from + ((to - from) * (i + 0.5)) / count);
  };
  const ys = along(outline.map((p) => p.y));
  return along(outline.map((p) => p.x)).flatMap((x) => ys.map((y) => ({ x, y })));
}

function boxOf(solid: Solid): { x0: number; x1: number; y0: number; y1: number; z1: number } {
  const { positions } = meshSolid(solid);
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z1: -Infinity };
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]] as [
      number,
      number,
      number,
    ];
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
    box.z1 = Math.max(box.z1, z);
  }
  return box;
}
