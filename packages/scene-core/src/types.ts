/**
 * Contracts inside the 3D side. Everything is in plan axes: millimetres, x right, y DOWN, z up from
 * the finished floor. Only the exporters change axes:
 *   Sculta    (x, -y, z) mm      (right-handed, Z up)
 *   glTF/three (x, z, y) / 1000  (metres, Y up)
 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Vec3 extends Vec2 {
  readonly z: number;
}

export type State = "existing" | "new" | "demolish";

export type EntityType =
  | "wall"
  | "opening"
  | "floor"
  | "ceiling"
  | "soffit"
  | "equipment"
  | "element"
  | "service"
  | "light";

/** Named face of a solid. A finish is put on a face, never on "the mesh". */
export type FaceName = "left" | "right" | "top" | "bottom" | "start" | "end" | "reveal" | "side";

/** Vertical hole through a wall. `s0`..`s1` run along the wall axis, measured from `a`. */
export interface Cut {
  /** Opening id: its reveal is painted and picked under this id. */
  readonly id: string;
  readonly s0: number;
  readonly s1: number;
  readonly z0: number;
  readonly z1: number;
}

/**
 * Height field that only changes along one direction: a drawn section, dragged. `points` are sorted
 * by `u`, already with arcs turned into short straight pieces. Constant outside the first and last.
 */
export interface HeightProfile {
  readonly origin: Vec2;
  /** Unit vector in plan axes. */
  readonly dir: Vec2;
  readonly points: readonly { readonly u: number; readonly h: number }[];
}

/** Vertical prism. The top is flat at `z1`, or follows `top` when it is there (never above `z1`). */
export interface PrismShape {
  readonly kind: "prism";
  /** Simple polygon, either winding. */
  readonly footprint: readonly Vec2[];
  /** Name of the vertical face that starts at the same index of `footprint`. */
  readonly edge_faces: readonly FaceName[];
  readonly z0: number;
  readonly z1: number;
  readonly top?: HeightProfile;
  /** Slab: the underside follows `bottom` instead of being flat at `z0` (ceilings). */
  readonly bottom?: HeightProfile;
  /** Worked lower edge (soffits): the listed footprint edges move in by `size` at the bottom. */
  readonly bevel?: {
    readonly edges: readonly number[];
    readonly size: number;
    readonly kind: "chamfer" | "round";
  };
  /** Only walls have these. */
  readonly axis?: { readonly a: Vec2; readonly b: Vec2; readonly thickness: number };
  readonly cuts?: readonly Cut[];
}

/** A section dragged horizontally: soffits with a worked edge, beams, counters. */
export interface ExtrusionShape {
  readonly kind: "extrusion";
  /** Section polygon: `s` to the right looking along the path, `z` up. */
  readonly section: readonly { readonly s: number; readonly z: number }[];
  readonly from: Vec3;
  readonly to: Vec3;
}

/** Cylinder or cone frustum between two points: ducts, knobs, legs. */
export interface TubeShape {
  readonly kind: "tube";
  readonly from: Vec3;
  readonly to: Vec3;
  readonly r0: number;
  readonly r1: number;
}

export type SimpleShape = PrismShape | ExtrusionShape | TubeShape;

/**
 * Several simple shapes that are one piece: a wire shelf, a perforated sheet. They touch and never
 * share volume, so the volume of the group is the sum of theirs.
 */
export interface GroupShape {
  readonly kind: "group";
  readonly shapes: readonly SimpleShape[];
}

export type Shape = SimpleShape | GroupShape;

export interface Solid {
  /** Node name: the entity id, or `<id>/<part>` when an entity has several pieces. */
  readonly id: string;
  readonly entity: string;
  readonly entity_type: EntityType;
  readonly state: State;
  readonly shape: Shape;
  /** Look when the person has not chosen a finish: a key of `DEFAULT_LOOKS`. */
  readonly look: string;
  /** Part of the piece it belongs to, `shelf_2`: what a person changes. A part can have several solids. */
  readonly part?: string;
  /** Material the person chose for this part, its group or the whole piece. It may be unknown here. */
  readonly material?: string;
  /** Some size was assumed. It is drawn in orange until somebody confirms it. */
  readonly assumed: boolean;
  /** Changes when the geometry or the chosen material change, and only then. */
  readonly hash: string;
}

export interface SolidWarning {
  readonly code:
    | "CEILING_ASSUMED"
    | "HEIGHT_ASSUMED"
    | "OPENING_CLAMPED"
    | "SPACE_OPEN"
    | "CLASH"
    | "WALLS_CROSS"
    | "WALL_SHORT"
    | "SKIPPED";
  readonly entity_ids: readonly string[];
  /** Spanish, plain words: the person reads it. */
  readonly message: string;
}

export interface SolidSet {
  readonly solids: readonly Solid[];
  readonly warnings: readonly SolidWarning[];
}

/** Which of the three views of the same plan: how it is today, the works, the design. */
export type Phase = "today" | "works" | "design";

/** Triangles of one solid, in plan axes. Watertight. */
export interface SolidMesh {
  readonly id: string;
  /** x, y, z per vertex, mm. */
  readonly positions: Float64Array;
  readonly indices: Uint32Array;
  /** Which triangles belong to each face. `cut` names the opening that owns a reveal. */
  readonly groups: readonly {
    readonly face: FaceName;
    readonly cut?: string;
    readonly start: number;
    readonly count: number;
  }[];
}
