import type { Point3 } from "@arquiagent/scan-contract";
import type { Element } from "./elements.ts";

export interface Dot {
  x: number;
  y: number;
}

/** A view without perspective: the room turned and seen from above, in points of the screen. */
export interface View {
  /** Degrees. */
  turn: number;
  tilt: number;
  /** Points per scan unit. */
  zoom: number;
  x0: number;
  y0: number;
}

export const FIRST_TURN = -24;
export const FIRST_TILT = 33;
/** Closer to the screen than this, a finger is on it. */
export const REACH = 24;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Without zoom nor centre. */
function flat({ x, y, z }: Point3, turn: number, tilt: number): Dot {
  const [c, s] = [Math.cos(radians(turn)), Math.sin(radians(turn))];
  const depth = x * s + y * c;
  return { x: x * c - y * s, y: -(depth * Math.sin(radians(tilt)) + z * Math.cos(radians(tilt))) };
}

export function project(point: Point3, { turn, tilt, zoom, x0, y0 }: View): Dot {
  const { x, y } = flat(point, turn, tilt);
  return { x: x0 + x * zoom, y: y0 + y * zoom };
}

/** Everything inside the box, centred, leaving `margin` on each side. */
export function fit(
  points: readonly Point3[],
  size: { width: number; height: number },
  margin: { x: number; top: number; bottom: number },
  turn = FIRST_TURN,
  tilt = FIRST_TILT,
): View {
  const dots = points.map((point) => flat(point, turn, tilt));
  const [xs, ys] = [dots.map(({ x }) => x), dots.map(({ y }) => y)];
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const [width, height] = [
    Math.max(1, size.width - 2 * margin.x),
    Math.max(1, size.height - margin.top - margin.bottom),
  ];
  const zoom = Math.min(
    width / Math.max(1e-6, right - left),
    height / Math.max(1e-6, bottom - top),
  );
  return {
    turn,
    tilt,
    zoom,
    x0: size.width / 2 - ((left + right) / 2) * zoom,
    y0: margin.top + height / 2 - ((top + bottom) / 2) * zoom,
  };
}

/** Into the screen. */
function away({ turn, tilt }: View): Point3 {
  const [s, c, down] = [Math.sin(radians(turn)), Math.cos(radians(turn)), radians(tilt)];
  return { x: s * Math.cos(down), y: c * Math.cos(down), z: -Math.sin(down) };
}

const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;

/** Larger is farther. */
export function depthOf(element: Element, view: View): number {
  const into = away(view);
  return (
    element.vertices.reduce((sum, vertex) => sum + dot(vertex, into), 0) / element.vertices.length
  );
}

/** Walls go clockwise, so the room is on their right: true when that side looks at the person. */
export function isBehind(wall: Element, view: View): boolean {
  const { a, b } = wall.longest;
  return dot({ x: b.y - a.y, y: a.x - b.x, z: 0 }, away(view)) < 0;
}

/** Faces of a box that look at the person. The rest hide behind them. */
export function visibleFaces(box: Element, view: View): number[][] {
  const into = away(view);
  const middle = (points: Point3[]): Point3 => ({
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
    z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
  });
  const centre = middle(box.vertices);
  if (box.kind !== "box") return box.faces;
  return box.faces.filter((face) => {
    const m = middle(face.map((i) => box.vertices[i] as Point3));
    return dot({ x: m.x - centre.x, y: m.y - centre.y, z: m.z - centre.z }, into) < -1e-9;
  });
}

function toSegment(p: Dot, a: Dot, b: Dot): { distance: number; along: number } {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const size = dx * dx + dy * dy;
  const along =
    size === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / size));
  return { distance: Math.hypot(p.x - a.x - along * dx, p.y - a.y - along * dy), along };
}

function inside(p: Dot, polygon: readonly Dot[]): boolean {
  let odd = false;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length] as Dot;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      odd = !odd;
  });
  return odd;
}

/** Which of these is under the finger: the nearest to the person. */
export function pick(elements: readonly Element[], view: View, at: Dot): Element | null {
  const hit = elements.filter((element) => {
    const dots = element.vertices.map((vertex) => project(vertex, view));
    // A wall in front is only drawn on the floor.
    if (element.kind === "wall" && !isBehind(element, view)) {
      return toSegment(at, dots[0] as Dot, dots[1] as Dot).distance <= REACH;
    }
    return element.faces.some((face) =>
      inside(
        at,
        face.map((i) => dots[i] as Dot),
      ),
    );
  });
  return hit.sort((a, b) => depthOf(a, view) - depthOf(b, view))[0] ?? null;
}

export interface End {
  point: Point3;
  /** false: it is a corner of the thing. true: the finger chose a place along an edge. */
  byHand: boolean;
}

/** The corner, or else the edge, nearest to the finger. A corner is copied exactly. */
export function snap(element: Element, view: View, at: Dot): End | null {
  const visible = new Set(visibleFaces(element, view).flat());
  const dots = element.vertices.map((vertex) => project(vertex, view));
  const [corner] = [...visible]
    .map((i) => ({ i, distance: Math.hypot(at.x - (dots[i] as Dot).x, at.y - (dots[i] as Dot).y) }))
    .sort((a, b) => a.distance - b.distance);
  if (corner && corner.distance <= REACH) {
    return { point: element.vertices[corner.i] as Point3, byHand: false };
  }
  const [edge] = element.edges
    .filter(([i, j]) => visible.has(i) && visible.has(j))
    .map(([i, j]) => ({ i, j, ...toSegment(at, dots[i] as Dot, dots[j] as Dot) }))
    .sort((a, b) => a.distance - b.distance);
  if (!edge || edge.distance > REACH) return null;
  const [a, b] = [element.vertices[edge.i] as Point3, element.vertices[edge.j] as Point3];
  const mix = (from: number, to: number) => from + (to - from) * edge.along;
  return { point: { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z) }, byHand: true };
}

const holds = ({ vertices, longest: { a, b } }: Element, face: number[]): boolean =>
  [a, b].every((end) => face.includes(vertices.indexOf(end)));
const isUpright = ({ vertices }: Element, face: number[]): boolean =>
  new Set(face.map((i) => (vertices[i] as Point3).z)).size > 1;

/** The room is turned until the thing shows its whole length to the person. */
export function turnFor(element: Element): number {
  const { a, b } = element.longest;
  const quarters = [0, 90, 180, 270].map((more) => {
    const view: View = { turn: FIRST_TURN + more, tilt: FIRST_TILT, zoom: 1, x0: 0, y0: 0 };
    const [p, q] = [project(a, view), project(b, view)];
    const seen =
      element.kind === "box"
        ? visibleFaces(element, view).some(
            (face) => isUpright(element, face) && holds(element, face),
          )
        : isBehind(element, view);
    return { turn: view.turn, shown: seen ? Math.hypot(p.x - q.x, p.y - q.y) : -1 };
  });
  return quarters.reduce((best, one) => (one.shown > best.shown + 1e-6 ? one : best)).turn;
}

/** Where the lens goes: above the finger and to its left; to the right when it does not fit. */
export function lensAt(finger: Dot, size: number): Dot {
  const half = size / 2;
  const y = Math.max(half + 2, finger.y - size - 8);
  // Without room above, it goes all the way to the side.
  const aside = finger.y - y > half ? half : size - 20;
  const left = finger.x - aside;
  return { x: left >= half ? left : finger.x + aside, y };
}
