import type { EntityType, State, Vec2 } from "../types.ts";

/**
 * A view of the model already turned into lines, in millimetres of the real thing. `x` to the right and
 * `y` DOWN, as in the plan: the screen draws it as it is and the exporter turns it once.
 */
export interface Drawing {
  readonly bounds: Bounds;
  /** Masonry the section goes through, filled. Even-odd: a ring inside another one is a hole. */
  readonly cuts: readonly CutArea[];
  readonly lines: readonly Line[];
  /** Thin lines of the notes: leaders, level marks. */
  readonly marks: readonly (readonly [Vec2, Vec2])[];
  readonly dims: readonly Dim[];
  readonly texts: readonly Text[];
  /** Numbers in a circle, that name a row of the list. */
  readonly balloons: readonly Balloon[];
}

export interface Bounds {
  readonly min_x: number;
  readonly min_y: number;
  readonly max_x: number;
  readonly max_y: number;
}

/** Decides the layer and the weight of a line. */
export type Role = "wall" | "opening" | "soffit" | "equipment";

export interface CutArea {
  readonly entity: string;
  readonly role: Role;
  readonly state: State;
  readonly rings: readonly (readonly Vec2[])[];
}

export interface Line {
  readonly entity: string;
  readonly role: Role;
  readonly a: Vec2;
  readonly b: Vec2;
  /** The section goes through it: a heavy line. */
  readonly heavy?: boolean;
}

export interface Dim {
  /** Measured points. */
  readonly a: Vec2;
  readonly b: Vec2;
  readonly line_a: Vec2;
  readonly line_b: Vec2;
  readonly value: number;
  /** Nobody said it: it is written with ≈. */
  readonly assumed: boolean;
  /** Where the number goes. `moved`: it does not fit on its stretch. */
  readonly text: {
    readonly at: Vec2;
    readonly size: number;
    readonly angle: number;
    readonly moved: boolean;
    readonly shown: string;
  };
}

export interface Text {
  /** Middle of the line of text; with `align`, its left or right end. */
  readonly at: Vec2;
  readonly text: string;
  readonly size: number;
  readonly align: "left" | "center" | "right";
}

export interface Balloon {
  readonly at: Vec2;
  readonly r: number;
  readonly text: string;
  readonly size: number;
}

/** How lengths are written: metres on a plan, millimetres for the workshop. */
export type Unit = "m" | "mm";

export const roleOf = (type: EntityType): Role =>
  type === "opening" || type === "soffit" || type === "equipment"
    ? type
    : type === "light"
      ? "equipment"
      : "wall";
