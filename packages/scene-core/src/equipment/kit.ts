import type { Equipment } from "@arquiagent/ops-schema";
import type { Shape, Vec2, Vec3 } from "../types.ts";

/** Looks used by equipment: keys of the default looks. */
export type Look =
  | "steel"
  | "steel_dark"
  | "glass"
  | "rubber"
  | "burner"
  | "white_appliance"
  | "counter"
  | "unknown";

export type Range = readonly [number, number];

export interface Part {
  readonly name: string;
  readonly look: Look;
  readonly shape: Shape;
}

/**
 * Drawing board of one piece, in its own frame: x from -W to W, y from -D (back) to D (front), z
 * from 0 to h. Every part is convex.
 */
export interface Kit {
  readonly label: string;
  readonly mount: NonNullable<Equipment["mount"]>;
  /** What was taken away or added to the usual shape. */
  readonly build: NonNullable<Equipment["build"]>;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Half width and half depth. */
  readonly W: number;
  readonly D: number;
  readonly parts: readonly Part[];
  box(name: string, look: Look, x: Range, y: Range, z: Range): void;
  /** Cylinder or cone along one axis, `at` on the other two (in x, y, z order). */
  tube(
    name: string,
    look: Look,
    axis: "x" | "y" | "z",
    at: readonly [number, number],
    along: Range,
    r0: number,
    r1?: number,
  ): void;
  /** Convex section in (y, z) dragged along x. */
  wedge(name: string, look: Look, x: Range, section: readonly (readonly [number, number])[]): void;
}

/** Nominal size, but never more than a share of the space there is: tiny pieces stay in proportion. */
export const cap = (nominal: number, share: number, space: number): number =>
  Math.min(nominal, share * space);

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Whole number of modules of about `module` mm that fit in `length`. */
export const modules = (length: number, module: number, min: number, max: number): number =>
  clamp(Math.round(length / module), min, max);

/** Splits a range in `n` equal cells with `gap` between them (not at the ends). */
export function cells([a, b]: Range, n: number, gap = 0): Range[] {
  const g = n > 1 ? Math.min(gap, (0.3 * (b - a)) / n) : 0;
  const size = (b - a - g * (n - 1)) / n;
  return Array.from({ length: n }, (_, i): Range => {
    const start = a + i * (size + g);
    return [start, i === n - 1 ? b : start + size];
  });
}

export const mid = ([a, b]: Range): number => (a + b) / 2;
export const span = ([a, b]: Range): number => b - a;
export const inset = ([a, b]: Range, by: number): Range => [a + by, b - by];
/** Piece of a range, by shares of its length. */
export const part = ([a, b]: Range, from: number, to: number): Range => [
  a + from * (b - a),
  a + to * (b - a),
];

export function createKit(
  label: string,
  size: { readonly w: number; readonly d: number; readonly h: number },
  mount: Kit["mount"],
  build: Kit["build"] = {},
): Kit {
  const parts: Part[] = [];
  return {
    label,
    mount,
    build,
    ...size,
    W: size.w / 2,
    D: size.d / 2,
    parts,
    box(name, look, x, y, z) {
      const footprint = [
        { x: x[0], y: y[0] },
        { x: x[1], y: y[0] },
        { x: x[1], y: y[1] },
        { x: x[0], y: y[1] },
      ];
      parts.push({
        name,
        look,
        shape: {
          kind: "prism",
          footprint,
          edge_faces: footprint.map(() => "side" as const),
          z0: z[0],
          z1: z[1],
        },
      });
    },
    tube(name, look, axis, [p, q], along, r0, r1 = r0) {
      const end = (t: number): Vec3 =>
        axis === "x"
          ? { x: t, y: p, z: q }
          : axis === "y"
            ? { x: p, y: t, z: q }
            : { x: p, y: q, z: t };
      parts.push({
        name,
        look,
        shape: { kind: "tube", from: end(along[0]), to: end(along[1]), r0, r1 },
      });
    },
    wedge(name, look, x, section) {
      parts.push({
        name,
        look,
        shape: {
          kind: "extrusion",
          section: section.map(([s, z]) => ({ s, z })),
          from: { x: x[0], y: 0, z: 0 },
          to: { x: x[1], y: 0, z: 0 },
        },
      });
    },
  };
}

/** From the frame of the piece to the plan: positive rotation is clockwise seen from above. */
export function place(shape: Shape, position: Vec2, rotationDeg: number, base: number): Shape {
  // Exact at right angles, where most pieces are: no 6e-17 left over in the coordinates.
  const turn = ((rotationDeg % 360) + 360) % 360;
  const angle = (turn * Math.PI) / 180;
  const cos = turn % 180 === 90 ? 0 : Math.cos(angle);
  const sin = turn % 180 === 0 ? 0 : Math.sin(angle);
  const at = (p: Vec2): Vec2 => ({
    x: position.x + p.x * cos - p.y * sin,
    y: position.y + p.x * sin + p.y * cos,
  });
  const at3 = (p: Vec3): Vec3 => ({ ...at(p), z: base + p.z });
  if (shape.kind === "prism") {
    return {
      ...shape,
      footprint: shape.footprint.map(at),
      z0: base + shape.z0,
      z1: base + shape.z1,
    };
  }
  if (shape.kind === "extrusion") {
    // The path stays at z 0 and the section carries the heights.
    return {
      ...shape,
      section: shape.section.map((p) => ({ s: p.s, z: base + p.z })),
      from: { ...at(shape.from), z: 0 },
      to: { ...at(shape.to), z: 0 },
    };
  }
  return { ...shape, from: at3(shape.from), to: at3(shape.to) };
}

/** Short stable text of a shape's numbers (cyrb53 over its JSON at 0.1 µm). Not for security. */
export function shapeHash(shape: Shape): string {
  const text = JSON.stringify(shape, (_, value: unknown) =>
    typeof value === "number" ? Math.round(value * 1e4) / 1e4 + 0 : value,
  );
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
}
