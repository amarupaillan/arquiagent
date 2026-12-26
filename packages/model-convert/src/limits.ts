/** What a manufacturer's file may cost. A real oven converts in seconds and weighs a few megabytes. */
export const LIMITS = {
  inputBytes: 50 * 1024 * 1024,
  outputBytes: 40 * 1024 * 1024,
  /** More than this and an iPad stops moving smoothly. */
  triangles: 400_000,
  milliseconds: 60_000,
  /** Of the whole process: Node itself takes about 100. */
  megabytes: 1536,
} as const;

export const FORMATS = ["step", "iges", "fbx", "dae", "gltf", "obj", "stl", "3ds"] as const;
/** These never say their units: the numbers come out as they were, and are not a size. */
export const UNITLESS: ReadonlySet<string> = new Set(["obj", "stl", "3ds"]);
/** `parts` is not a file of a manufacturer: it is what `cad_worker.equipment` took out of a DWG. */
export type Format = (typeof FORMATS)[number] | "parts";

/** `apart`: it is fine, but its data is in other files that did not come. */
export type Failure =
  "too_big" | "too_heavy" | "too_slow" | "out_of_memory" | "damaged" | "empty" | "apart";

/** Known size in millimetres: tells which way is up in an OBJ, whose format never says it. */
export interface Size {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}
