import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  drawPattern,
  lampRadiance,
  lampRect,
  type Material,
  outsideHoles,
  patchContext,
  type Phase,
  placedLamps,
  planSolids,
  type SceneDoc,
  solidPatches,
  spacesOf,
  sunThrough,
} from "@arquiagent/scene-core";

import type { RenderMaterial, RenderScene, RenderTexture, Xyz } from "./types.ts";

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

const metres = (p: PlanPoint): Xyz => [p.x / 1000, p.z / 1000, p.y / 1000];

/**
 * The scene of a draft photo from the plan: the same surfaces and finishes the viewer draws, with
 * the lamps of the plan and daylight through the windows. Nobody has said where north is.
 */
export function planPhoto(plan: PlanDoc, scene: SceneDoc, options: PlanPhotoOptions): RenderScene {
  const { camera, phase = "design", textureSize = 1024 } = options;
  const { solids } = planSolids(plan, { phase, services: false });
  const context = patchContext(plan, phase);
  const patches = solids
    .filter((solid) => solid.entity_type !== "light")
    .flatMap((solid) => solidPatches(solid, scene, context));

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
    lights: placedLamps(plan, solids, spaces, camera.position)
      .filter((lamp) => lamp.lumens > 0)
      .map((lamp) => ({ ...lampRect(lamp), radiance: lampRadiance(lamp) })),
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
