import type { Shape, SimpleShape, Vec3 } from "../types.ts";

export type Axis = "x" | "y" | "z";
export type Range = readonly [number, number];
export const AXES = ["x", "y", "z"] as const;

/** Space a part takes, in the frame of the piece. */
export type Bounds = Readonly<Record<Axis, Range>>;

export const span = ([a, b]: Range): number => b - a;

/** The simple closed shapes of a shape: itself, or the ones it is made of. */
export const simpleShapes = (shape: Shape): readonly SimpleShape[] =>
  shape.kind === "group" ? shape.shapes : [shape];

/** One shape out of several. */
export const joined = (shapes: readonly SimpleShape[]): Shape | undefined =>
  shapes.length > 1 ? { kind: "group", shapes } : shapes[0];

/** Exact box around some shapes, in whatever frame they are. */
export function boundsOf(shapes: readonly Shape[]): Bounds {
  const low = { x: Infinity, y: Infinity, z: Infinity };
  const high = { x: -Infinity, y: -Infinity, z: -Infinity };
  const reach = (p: Vec3): void => {
    for (const axis of AXES) {
      low[axis] = Math.min(low[axis], p[axis]);
      high[axis] = Math.max(high[axis], p[axis]);
    }
  };
  for (const shape of shapes.flatMap(simpleShapes)) {
    if (shape.kind === "prism") {
      for (const p of shape.footprint) {
        reach({ ...p, z: shape.z0 });
        reach({ ...p, z: shape.z1 });
      }
    } else if (shape.kind === "extrusion") {
      const { from, to } = shape;
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
      for (const end of [from, to]) {
        for (const p of shape.section) {
          reach({ x: end.x - dy * p.s, y: end.y + dx * p.s, z: end.z + p.z });
        }
      }
    } else {
      const { from, to } = shape;
      const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
      const side = (axis: Axis): number =>
        Math.sqrt(Math.max(0, 1 - ((to[axis] - from[axis]) / length) ** 2));
      for (const [end, r] of [
        [from, shape.r0],
        [to, shape.r1],
      ] as const) {
        for (const k of [-r, r]) {
          reach({
            x: end.x + k * side("x"),
            y: end.y + k * side("y"),
            z: end.z + k * side("z"),
          });
        }
      }
    }
  }
  return { x: [low.x, high.x], y: [low.y, high.y], z: [low.z, high.z] };
}

/** `value * scale + move`, axis by axis. Scales are positive: nothing is ever mirrored. */
export interface Stretch {
  readonly scale: Vec3;
  readonly move: Vec3;
}
export const STILL: Stretch = { scale: { x: 1, y: 1, z: 1 }, move: { x: 0, y: 0, z: 0 } };

export const isStill = ({ scale, move }: Stretch): boolean =>
  AXES.every((axis) => scale[axis] === 1 && move[axis] === 0);

/** Thinner than this, in mm, the points around a tube are one and the same for the mesh. */
const THINNEST = 0.005;

/**
 * Stretches and moves a shape drawn in the frame of its piece, where everything runs along an axis.
 * A tube stays round: across, it follows the axis that changes.
 */
export function stretched<S extends SimpleShape>(shape: S, by: Stretch): S;
export function stretched(shape: SimpleShape, by: Stretch): SimpleShape {
  if (isStill(by)) return shape;
  const { scale, move } = by;
  const x = (v: number): number => v * scale.x + move.x;
  const y = (v: number): number => v * scale.y + move.y;
  const z = (v: number): number => v * scale.z + move.z;
  if (shape.kind === "prism") {
    return {
      ...shape,
      footprint: shape.footprint.map((p) => ({ x: x(p.x), y: y(p.y) })),
      z0: z(shape.z0),
      z1: z(shape.z1),
    };
  }
  if (shape.kind === "extrusion") {
    // It runs along x; the section carries the heights and the path stays at z 0.
    return {
      ...shape,
      section: shape.section.map((p) => ({ s: p.s * scale.y, z: z(p.z) })),
      from: { x: x(shape.from.x), y: y(shape.from.y), z: 0 },
      to: { x: x(shape.to.x), y: y(shape.to.y), z: 0 },
    };
  }
  const { from, to } = shape;
  const along = AXES.reduce((a, b) =>
    Math.abs(to[b] - from[b]) > Math.abs(to[a] - from[a]) ? b : a,
  );
  const across = AXES.filter((axis) => axis !== along).map((axis) => scale[axis]);
  const changed = across.filter((k) => k !== 1);
  const k = changed.length === 0 ? 1 : changed.reduce((a, b) => a + b, 0) / changed.length;
  const at = (p: Vec3): Vec3 => ({ x: x(p.x), y: y(p.y), z: z(p.z) });
  const thick = (r: number): number => (r > 0 ? Math.max(r * k, THINNEST) : r);
  return { ...shape, from: at(from), to: at(to), r0: thick(shape.r0), r1: thick(shape.r1) };
}

export const stretchedShape = (shape: Shape, by: Stretch): Shape =>
  shape.kind === "group"
    ? { ...shape, shapes: shape.shapes.map((s) => stretched(s, by)) }
    : stretched(shape, by);

/** Two in a row as one. */
export function after(first: Stretch, second: Stretch): Stretch {
  const both = (axis: Axis): [number, number] => [
    first.scale[axis] * second.scale[axis],
    first.move[axis] * second.scale[axis] + second.move[axis],
  ];
  const [x, y, z] = [both("x"), both("y"), both("z")];
  return { scale: { x: x[0], y: y[0], z: z[0] }, move: { x: x[1], y: y[1], z: z[1] } };
}
