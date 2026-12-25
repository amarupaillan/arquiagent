import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  drawPattern,
  GLOW,
  type Lamp,
  LAMP_KINDS,
  lampRadiance,
  lampRect,
  lampSolids,
  type LibraryModel,
  type LightRect,
  type Material,
  outsideHoles,
  type Patch,
  patchContext,
  type Phase,
  placedLamps,
  placeModels,
  planSolids,
  type SceneDoc,
  type Solid,
  solidPatches,
  spacesOf,
} from "@arquiagent/scene-core";

import { encodeGlb, type GlbMesh } from "./glb.ts";
import { encodePng } from "./png.ts";

type Rgb = readonly [number, number, number];
type Xyz = readonly [number, number, number];

/** From where the photo is taken, in the axes of the live view: metres, y up. */
export interface BundleCamera {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
  /** Millimetres, for a film of 36 mm on the longer side. */
  readonly lens: number;
}

/** The way of the camera in a video. It goes smoothly through every point, in order. */
export interface BundleWalk {
  /** Frames per second: a whole number, 1 to 60. */
  readonly fps: number;
  /** `at`: its second. The first one is 0 and each one is later than the one before. */
  readonly points: readonly (BundleCamera & { readonly at: number })[];
}

export interface BundleOptions {
  readonly camera: BundleCamera;
  /** With it, a video is made instead of a photo. `camera` still says which room is lit. */
  readonly walk?: BundleWalk;
  readonly width: number;
  readonly height: number;
  readonly phase?: Phase;
  /** Rays per pixel, at most. */
  readonly samples?: number;
  /** The longest side of a drawing, in pixels. Less is only for a quick look. */
  readonly drawingPx?: number;
  /** Reads one of the photographs of surfaces (`acero-color.jpg`). */
  readonly photograph: (file: string) => Promise<Uint8Array>;
  /** The 3D files of the products in the plan, by product. `url` is only its name here. */
  readonly models?: ReadonlyMap<string, LibraryModel & { readonly file: Uint8Array }>;
}

/** How a surface answers to light. A name of file is one of the files of the bundle. */
export interface BundleSurface {
  readonly kind: "surface" | "glass" | "glow";
  /** sRGB, 0 to 1. With `color_file`, what multiplies it is `gain`. */
  readonly color: Rgb;
  readonly metalness: number;
  readonly roughness: number;
  readonly color_file?: string;
  /** Grey, or the green of a colour one. It multiplies `roughness`. */
  readonly roughness_file?: string;
  readonly normal_file?: string;
  readonly gain?: number;
  readonly relief?: number;
  readonly opacity?: number;
  readonly clearcoat?: number;
  readonly clearcoat_roughness?: number;
  readonly anisotropy?: number;
  readonly transmission?: number;
  readonly ior?: number;
  /** Only for what shines: linear, in units of the studio. */
  readonly radiance?: Rgb;
}

export interface BundleLamp extends LightRect {
  readonly round: boolean;
  readonly spread_deg: number;
  readonly radiance: Rgb;
}

/** What `services/render-worker` reads. It never has the name of the plan nor of the client. */
export interface BundleSettings {
  readonly version: 1;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
  readonly camera: { readonly position: Xyz; readonly target: Xyz; readonly lens: number };
  readonly walk?: {
    readonly fps: number;
    readonly points: readonly {
      readonly at: number;
      readonly position: Xyz;
      readonly target: Xyz;
      readonly lens: number;
    }[];
  };
  readonly lamps: readonly BundleLamp[];
  /** Holes that look outside: the light of the day comes in through them. */
  readonly portals: readonly (LightRect & { readonly out: Xyz })[];
  readonly materials: Readonly<Record<string, BundleSurface>>;
  readonly models: readonly { readonly file: string; readonly matrix: readonly number[] }[];
}

export interface BundleFile {
  readonly name: string;
  readonly data: Uint8Array;
}

/**
 * Photographs of a surface, by the finish they stand for: the ones of the live view
 * (`scene-view/src/real-materials.ts`).
 */
interface Photographed {
  readonly file: string;
  /** Real size of the photograph, mm. */
  readonly size: number;
  readonly gain?: number;
  readonly metal?: boolean;
  readonly roughness?: number;
  readonly relief?: number;
}
const STEEL: Photographed = {
  file: "acero",
  size: 900,
  metal: true,
  gain: 1.95,
  roughness: 0.62,
  relief: 0.3,
};
const DARK_STEEL: Photographed = { ...STEEL, gain: 0.35, roughness: 0.75 };
const WALNUT: Photographed = { file: "nogal", size: 1800 };
const PHOTOGRAPHED: Readonly<Record<string, Photographed>> = {
  roble: { file: "roble", size: 1830 },
  nogal: WALNUT,
  "acero-inox-304": STEEL,
  "acero-negro": DARK_STEEL,
};

/** Optional words of the wider catalogue of finishes. The ones that are not there are not sent. */
const FINER = ["clearcoat", "clearcoat_roughness", "anisotropy", "transmission", "ior"] as const;

/** The longest side of a drawing, in pixels, and how fine it is. */
const MOST_PX = 2048;
const PX_PER_MM = 1.7;

/** The plan with its finishes, its lamps and a camera, as the files the realistic render needs. */
export async function sceneBundle(
  plan: PlanDoc,
  scene: SceneDoc,
  options: BundleOptions,
): Promise<{ settings: BundleSettings; files: BundleFile[] }> {
  const { camera, phase = "design", models = new Map() } = options;
  const { solids } = planSolids(plan, { phase });
  const context = patchContext(plan, phase);
  const spaces = spacesOf(plan, phase);
  const placed = placeModels(plan, solids, models);
  const own = new Set(placed.map((p) => p.entity));

  const files = new Map<string, Uint8Array>();
  const surfaces: Record<string, BundleSurface> = {};
  const meshes: GlbMesh[] = [];
  const draw = (solid: Solid, name: (patch: Patch) => string): void => {
    const parts = new Map<string, Patch[]>();
    for (const patch of solidPatches(solid, scene, context)) {
      const key = name(patch);
      parts.set(key, [...(parts.get(key) ?? []), patch]);
    }
    meshes.push({
      name: solid.id,
      primitives: [...parts].map(([material, patches]) => ({
        material,
        position: joined(patches.map((p) => p.position)),
        normal: joined(patches.map((p) => p.normal)),
        uv: joined(patches.map((p) => uvOf(p))),
      })),
    });
  };

  const used = new Map<string, Material>();
  const nameOf = (patch: Patch): string => {
    const { material } = patch;
    // Two finishes of the same material can have another colour or another tile.
    const same = [...used].find(([, m]) => m === material || sameLook(m, material));
    if (same !== undefined) return same[0];
    const name = used.has(material.key) ? `${material.key}~${used.size}` : material.key;
    used.set(name, material);
    return name;
  };
  for (const solid of solids) {
    if (solid.entity_type === "light" || own.has(solid.entity)) continue;
    draw(solid, nameOf);
  }

  const eye = { x: camera.position.x * 1000, y: camera.position.z * 1000 };
  const lamps = placedLamps(plan, solids, spaces, eye);
  lamps.forEach((lamp, i) => {
    const glow = `glow-${i}`;
    surfaces[glow] = glowing(lamp);
    for (const solid of lampSolids(lamp, lamp.id ?? `lamp-${i}`)) {
      draw(solid, solid.id.endsWith(GLOW) ? () => glow : nameOf);
    }
  });
  for (const [name, material] of used) {
    surfaces[name] = await surfaceOf(name, material, files, options);
  }

  const sent = new Map<string, string>();
  for (const { url } of placed) {
    if (sent.has(url)) continue;
    const model = [...models.values()].find((m) => m.url === url);
    const name = `model-${sent.size}.glb`;
    sent.set(url, name);
    if (model !== undefined) files.set(name, model.file);
  }
  files.set("scene.glb", encodeGlb(meshes));

  const xyz = (p: BundleCamera["position"]): Xyz => [p.x, p.y, p.z];
  const settings: BundleSettings = {
    version: 1,
    width: options.width,
    height: options.height,
    samples: options.samples ?? 1024,
    camera: { position: xyz(camera.position), target: xyz(camera.target), lens: camera.lens },
    ...(options.walk === undefined
      ? {}
      : {
          walk: {
            fps: options.walk.fps,
            points: options.walk.points.map(({ at, position, target, lens }) => ({
              at,
              position: xyz(position),
              target: xyz(target),
              lens,
            })),
          },
        }),
    lamps: lamps
      .filter((lamp) => lamp.lumens > 0)
      .map((lamp) => ({
        ...lampRect(lamp),
        round: LAMP_KINDS[lamp.kind].round,
        spread_deg: LAMP_KINDS[lamp.kind].spread_deg,
        radiance: lampRadiance(lamp),
      })),
    portals: outsideHoles(solids, spaces).map(({ rect, out }) => ({
      ...rect,
      out: [out.x, 0, out.y],
    })),
    materials: surfaces,
    models: placed.map(({ url, matrix }) => ({ file: sent.get(url) as string, matrix })),
  };
  return { settings, files: [...files].map(([name, data]) => ({ name, data })) };
}

/**
 * Everything in one block, to be sent in one go: the length of the heading (4 bytes, big end first),
 * the heading as JSON, and the files one after the other.
 */
export function packBundle({
  settings,
  files,
}: {
  readonly settings: BundleSettings;
  readonly files: readonly BundleFile[];
}): Uint8Array {
  const heading = Buffer.from(
    JSON.stringify({ settings, files: files.map((f) => ({ name: f.name, size: f.data.length })) }),
    "utf8",
  );
  const length = Buffer.alloc(4);
  length.writeUInt32BE(heading.length, 0);
  return Buffer.concat([length, heading, ...files.map((f) => f.data)]);
}

const sameLook = (a: Material, b: Material): boolean =>
  a.key === b.key && JSON.stringify(a) === JSON.stringify(b);

function glowing(lamp: Lamp): BundleSurface {
  const on = lamp.lumens > 0;
  return {
    kind: on ? "glow" : "surface",
    color: [0.9, 0.9, 0.89],
    metalness: 0,
    roughness: 0.5,
    ...(on ? { radiance: lampRadiance(lamp) } : {}),
  };
}

const photographOf = (material: Material): Photographed | undefined =>
  material.texture !== undefined && Object.hasOwn(PHOTOGRAPHED, material.key)
    ? PHOTOGRAPHED[material.key]
    : undefined;

/** The uv of a finish counts repeats of its drawing, up from the bottom. A photograph has another size. */
function uvOf({ uv, material }: Patch): Float32Array {
  const real = photographOf(material);
  const tile = material.texture?.tile_mm;
  const [su, sv] = real && tile ? [tile.w / real.size, tile.h / real.size] : [1, 1];
  return uv.map((value, i) => (i % 2 === 0 ? value * su : 1 - value * sv));
}

async function surfaceOf(
  name: string,
  material: Material,
  files: Map<string, Uint8Array>,
  { photograph, drawingPx = MOST_PX }: Pick<BundleOptions, "photograph" | "drawingPx">,
): Promise<BundleSurface> {
  const finer = material as unknown as Record<string, unknown>;
  const base: BundleSurface = {
    kind: material.group === "glass" ? "glass" : "surface",
    color: material.color,
    metalness: material.metalness,
    roughness: material.roughness,
    ...(material.opacity === undefined ? {} : { opacity: material.opacity }),
    ...Object.fromEntries(
      FINER.flatMap((word) => {
        const value = finer[word];
        return typeof value === "number" && Number.isFinite(value) ? [[word, value]] : [];
      }),
    ),
  };
  const real = photographOf(material);
  if (real !== undefined) {
    const [color, roughness, normal] = ["color", "rugosidad", "normal"].map(
      (what) => `${real.file}-${what}.jpg`,
    ) as [string, string, string];
    for (const file of [color, roughness, normal]) {
      if (!files.has(file)) files.set(file, await photograph(file));
    }
    return {
      ...base,
      metalness: real.metal ? 1 : 0,
      roughness: real.roughness ?? 1,
      gain: real.gain ?? 1,
      relief: real.relief ?? 1,
      color_file: color,
      roughness_file: roughness,
      normal_file: normal,
    };
  }
  if (material.texture === undefined || base.kind === "glass") return base;
  const { w, h } = material.texture.tile_mm;
  const image = drawPattern(
    material,
    Math.round(Math.min(drawingPx, Math.max(512, Math.max(w, h) * PX_PER_MM))),
  );
  // A finish with its own colour or tile is called `ceramica|e8e8e5|300x600`: not a name of file.
  let own = name.replace(/[^A-Za-z0-9_.~-]/g, "_").slice(0, 80);
  while (files.has(`${own}-color.png`)) own += "_";
  const put = (what: string, data: Uint8ClampedArray): string => {
    const file = `${own}-${what}.png`;
    files.set(
      file,
      encodePng(
        image.width,
        image.height,
        new Uint8Array(data.buffer, data.byteOffset, data.length),
      ),
    );
    return file;
  };
  return {
    ...base,
    color_file: put("color", image.color),
    ...(image.roughness
      ? // The drawing already says how rough each point is.
        { roughness: 1, roughness_file: put("roughness", image.roughness) }
      : {}),
    ...(image.normal ? { normal_file: put("normal", image.normal) } : {}),
  };
}

function joined(parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
