import { Finish, Id, Pt, TargetKey } from "@arquiagent/ops-schema";
import { z } from "zod";

/**
 * What the plan does not know: finishes, decoration, lights and cameras. Architecture is never
 * here. A finish is addressed by target:
 *   "w3:left"      one face of a wall (looking from a to b)
 *   "sp1:walls"    every wall face that looks into a space
 *   "sp1:floor"    its floor;  "sp1:ceiling" its ceiling
 *   "*:floor"      the same for every space
 *   "e2"           a whole piece;  "e2/door" one of its parts; "e2/shelf" every shelf of it
 */
const mm = z.number().finite().min(-1_000_000).max(1_000_000);
const Pt3 = z.strictObject({ x: Pt.shape.x, y: Pt.shape.y, z: mm });

// They are kept in the plan, so their shape is in the contract of the plan.
export { Finish, TargetKey };

/** Piece and slot of a target. The id of a piece may have colons of its own ("room:w1-w2-w3"). */
export function targetParts(target: string): { piece: string; slot?: string } {
  const [, piece, slot] =
    /^(.+):(left|right|top|bottom|start|end|reveal|side|walls|floor|ceiling)$/s.exec(target) ?? [];
  return piece === undefined || slot === undefined ? { piece: target } : { piece, slot };
}

export const Camera = z.strictObject({
  id: Id,
  name: z.string().min(1).max(80),
  position: Pt3,
  target: Pt3,
  fov_deg: z.number().finite().min(10).max(120),
});

export const Light = z.strictObject({
  id: Id,
  kind: z.enum(["ceiling_panel", "spot", "sun"]),
  position: Pt3,
  /** Panels: size in plan. */
  size: z.strictObject({ w: mm, d: mm }).optional(),
  /** Relative strength: 1 is normal. */
  power: z.number().finite().min(0).max(10),
  kelvin: z.number().finite().min(1800).max(10_000).optional(),
});

export const Prop = z.strictObject({
  id: Id,
  asset_id: Id,
  position: Pt3,
  rotation: z.number().finite().min(-360).max(360),
  provisional: z.literal(true),
});

export const SceneDoc = z.strictObject({
  schema_version: z.literal(1),
  based_on: z.strictObject({ plan: z.string().max(200) }),
  materials: z.record(TargetKey, Finish),
  props: z.record(Id, Prop),
  lights: z.record(Id, Light),
  cameras: z.record(Id, Camera),
  /** Targets whose piece is gone. They are asked about, never lost in silence. */
  orphans: z.array(TargetKey),
});

/** Atomic changes of the scene. Architecture goes through the plan ops instead. */
export const SceneOp = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("finish.set"), target: TargetKey, finish: Finish }),
  z.strictObject({ op: z.literal("finish.clear"), target: TargetKey }),
  z.strictObject({ op: z.literal("light.set"), light: Light }),
  z.strictObject({ op: z.literal("light.delete"), id: Id }),
  z.strictObject({ op: z.literal("camera.set"), camera: Camera }),
  z.strictObject({ op: z.literal("camera.delete"), id: Id }),
  z.strictObject({ op: z.literal("prop.set"), prop: Prop }),
  z.strictObject({ op: z.literal("prop.delete"), id: Id }),
]);

export type Camera = z.infer<typeof Camera>;
export type Light = z.infer<typeof Light>;
export type Prop = z.infer<typeof Prop>;
export type SceneDoc = z.infer<typeof SceneDoc>;
export type SceneOp = z.infer<typeof SceneOp>;

export const emptyScene = (plan: string): SceneDoc => ({
  schema_version: 1,
  based_on: { plan },
  materials: {},
  props: {},
  lights: {},
  cameras: {},
  orphans: [],
});

/**
 * A finish as the viewer, the exporter and the renderer see it. `texture` is a tile that repeats
 * every `tile_mm`; the three of them read the SAME uv (see uv.ts), so what is chosen is what is
 * delivered.
 */
export interface Material {
  readonly key: string;
  /** Spanish name for the swatch. */
  readonly name: string;
  readonly group: "wall" | "floor" | "ceiling" | "metal" | "wood" | "stone" | "glass" | "other";
  /** sRGB 0..1 */
  readonly color: readonly [number, number, number];
  readonly metalness: number;
  readonly roughness: number;
  readonly opacity?: number;
  /** Layer of lacquer or resin on top, 0..1, and how rough that layer is. */
  readonly clearcoat?: number;
  readonly clearcoat_roughness?: number;
  /** Brushed metal, 0..1: the scratches go along u, and the shine spreads across them. */
  readonly anisotropy?: number;
  /** Light that goes through it, 0..1, for what is neither clear glass nor opaque. */
  readonly transmission?: number;
  /** Of what is not a metal. 1.5 when it is not said. */
  readonly ior?: number;
  readonly texture?: {
    /** Real size of one repeat. */
    readonly tile_mm: { readonly w: number; readonly h: number };
    /** Name of a procedural pattern drawn by code (patterns.ts), or a file with its licence. */
    readonly pattern: string;
    readonly params?: Readonly<Record<string, number | string>>;
  };
  readonly licence: "own" | "CC0" | "supplier";
  readonly source?: string;
}
