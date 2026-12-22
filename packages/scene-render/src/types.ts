import type { Material } from "@arquiagent/scene-core";

/**
 * What the draft photo needs, as plain data. Axes are glTF's: metres, Y up, right-handed.
 * Colours a person picks (`color`, texture bytes) are sRGB, like in scene-core. Light
 * (`radiance`, `emissive`, sky, sun) is linear and in any unit: exposure is automatic, so only the
 * proportion between lights matters. A normal ceiling panel is about 10.
 */
export type Rgb = readonly [number, number, number];
export type Xyz = readonly [number, number, number];

export interface RenderTexture {
  readonly width: number;
  readonly height: number;
  /** sRGB, first row at v = 0. Multiplies `color`, as in glTF. Alpha is ignored. */
  readonly rgba: Uint8Array | Uint8ClampedArray;
  /** 1, 3 or 4 bytes per pixel, the first one counts. Multiplies `roughness`. */
  readonly roughness?: Uint8Array | Uint8ClampedArray;
  /** Tangent space, glTF convention (green is up). 3 or 4 bytes per pixel. */
  readonly normal?: Uint8Array | Uint8ClampedArray;
}

export interface RenderMaterial extends Pick<Material, "color" | "metalness" | "roughness"> {
  /** Below 1 it is thin glass: a sheet without thickness that reflects and lets light through. */
  readonly opacity?: number;
  /** Seen by camera and bounces, but never aimed at. Real lamps go in `lights`. */
  readonly emissive?: Rgb;
  /** Repeats in both directions. */
  readonly texture?: RenderTexture;
}

export interface Triangles {
  /** Nine numbers per triangle. */
  readonly positions: Float32Array;
  /** Six numbers per triangle. Without them, textures are not drawn. */
  readonly uvs?: Float32Array;
  /** Index in `materials`, one per triangle. */
  readonly material: Uint32Array;
}

/** Parallelogram given by its centre and its two full edges. */
export interface Rect {
  readonly center: Xyz;
  readonly u: Xyz;
  readonly v: Xyz;
}

/** Shines only towards `u` x `v`. */
export interface AreaLight extends Rect {
  readonly radiance: Rgb;
}

export interface Sky {
  readonly zenith: Rgb;
  readonly horizon: Rgb;
  /** What is seen below the horizon. */
  readonly ground: Rgb;
}

export interface Sun {
  /** From the scene towards the sun. */
  readonly direction: Xyz;
  /** On a surface that faces it. */
  readonly irradiance: Rgb;
  /** Bigger is a softer shadow edge. The real one is 0.27. */
  readonly radius_deg?: number;
}

export interface RenderCamera {
  readonly position: Xyz;
  readonly target: Xyz;
  /** Vertical, as in three.js. */
  readonly fov_deg: number;
}

export interface RenderScene {
  readonly triangles: Triangles;
  readonly materials: readonly RenderMaterial[];
  readonly lights: readonly AreaLight[];
  readonly sky?: Sky;
  readonly sun?: Sun;
  /** Window holes. Optional: they do not change the picture, they take the noise out of it. */
  readonly portals?: readonly Rect[];
  readonly camera: RenderCamera;
}

export interface RenderProgress {
  /** 0..1 */
  readonly done: number;
  readonly elapsed_ms: number;
}

export interface RenderOptions {
  readonly width?: number;
  readonly height?: number;
  /** Samples per pixel. */
  readonly spp?: number;
  /** Time budget for the whole photo. At least one sample per pixel is always taken. */
  readonly seconds?: number;
  readonly seed?: number;
  /** Never more than cores - 2. */
  readonly workers?: number;
  readonly max_bounces?: number;
  readonly denoise?: boolean;
  /** Stops of light over (or under) the automatic exposure. */
  readonly exposure_ev?: number;
  /** Cuts rare, very bright samples. Default true; false is unbiased. */
  readonly clamp?: boolean;
  readonly onProgress?: (progress: RenderProgress) => void;
  /** Aborting rejects with the reason of the signal. */
  readonly signal?: AbortSignal;
}

export interface RenderStats {
  /** Average samples per pixel really taken. */
  readonly spp: number;
  readonly paths: number;
  readonly rays: number;
  readonly triangles: number;
  readonly workers: number;
  readonly build_ms: number;
  readonly trace_ms: number;
  readonly denoise_ms: number;
  readonly total_ms: number;
  readonly exposure: number;
  readonly stopped_by_time: boolean;
}

export interface StillImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly stats: RenderStats;
}
