/**
 * How the camera moves. Pure numbers, in glTF axes and metres (y up), so it can be tested without a
 * screen. Two ways of looking: around the model from outside, and standing inside a space.
 */
export interface Vec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Pose {
  readonly mode: "around" | "inside";
  /** What it looks at (around) or where the eyes are (inside). */
  readonly anchor: Vec;
  /** Turn around the vertical, radians. 0 looks from the bottom of the plan towards the top. */
  readonly turn: number;
  /** Angle from the vertical (around), or of the head over the horizon (inside). */
  readonly tilt: number;
  readonly distance: number;
}

export const EYE_HEIGHT = 1.6;
const TILT = { min: 0.02, max: 1.5 } as const;
const HEAD = { min: -1.2, max: 1.2 } as const;
const DISTANCE = { min: 0.8, max: 80 } as const;

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

export function eyeOf(pose: Pose): { position: Vec; target: Vec } {
  if (pose.mode === "inside") {
    const { anchor, turn, tilt } = pose;
    return {
      position: anchor,
      target: {
        x: anchor.x - Math.sin(turn) * Math.cos(tilt),
        y: anchor.y + Math.sin(tilt),
        z: anchor.z - Math.cos(turn) * Math.cos(tilt),
      },
    };
  }
  const flat = Math.sin(pose.tilt) * pose.distance;
  return {
    target: pose.anchor,
    position: {
      x: pose.anchor.x + Math.sin(pose.turn) * flat,
      y: pose.anchor.y + Math.cos(pose.tilt) * pose.distance,
      z: pose.anchor.z + Math.cos(pose.turn) * flat,
    },
  };
}

/** One finger. Never goes under the floor. */
export function rotate(pose: Pose, dx: number, dy: number): Pose {
  const k = 0.006;
  if (pose.mode === "inside") {
    // The room follows the finger, as if it were being dragged.
    return {
      ...pose,
      turn: pose.turn + dx * k * 0.6,
      tilt: clamp(pose.tilt + dy * k * 0.6, HEAD.min, HEAD.max),
    };
  }
  return {
    ...pose,
    turn: pose.turn - dx * k,
    tilt: clamp(pose.tilt - dy * k, TILT.min, TILT.max),
  };
}

/** Two fingers moving together. `perPixel` is the size of a pixel at the anchor, metres. */
export function pan(pose: Pose, dx: number, dy: number, perPixel: number): Pose {
  const c = Math.cos(pose.turn);
  const s = Math.sin(pose.turn);
  const right = -dx * perPixel;
  const back = -dy * perPixel;
  return {
    ...pose,
    anchor: {
      x: pose.anchor.x + right * c + back * s,
      y: pose.anchor.y,
      z: pose.anchor.z - right * s + back * c,
    },
  };
}

/** Pinch or wheel. `factor` over 1 comes closer; inside, it walks. */
export function zoom(
  pose: Pose,
  factor: number,
  inside?: readonly { x: number; z: number }[],
): Pose {
  if (pose.mode === "around") {
    // The whole view of a very big plan starts beyond the limit: from there it only comes closer.
    const max = Math.max(DISTANCE.max, pose.distance);
    return { ...pose, distance: clamp(pose.distance / factor, DISTANCE.min, max) };
  }
  const step = Math.log(factor) * 2;
  const next = {
    x: pose.anchor.x - Math.sin(pose.turn) * step,
    y: pose.anchor.y,
    z: pose.anchor.z - Math.cos(pose.turn) * step,
  };
  return inside !== undefined && !roomy(next, inside) ? pose : { ...pose, anchor: next };
}

/** Is there room for a person here: inside the outline and not against a wall? */
export function roomy(
  p: { x: number; z: number },
  outline: readonly { x: number; z: number }[],
  gap = 0.25,
): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const a = outline[i] as { x: number; z: number };
    const b = outline[j] as { x: number; z: number };
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz) < gap) return false;
  }
  return inside;
}

/** The whole model in view, from above and in front, a little to the right. */
export function homePose(box: { min: Vec; max: Vec }, fovDeg: number, aspect: number): Pose {
  const size = {
    x: box.max.x - box.min.x,
    y: box.max.y - box.min.y,
    z: box.max.z - box.min.z,
  };
  // Looks at the lower part, where the things are, so the top corners are the farthest ones.
  const low = 0.2;
  const radius = Math.hypot(size.x / 2, size.y * (1 - low), size.z / 2);
  const half = (fovDeg * Math.PI) / 360;
  const narrow = Math.min(half, Math.atan(Math.tan(half) * aspect));
  return {
    mode: "around",
    anchor: {
      x: (box.min.x + box.max.x) / 2,
      y: box.min.y + size.y * low,
      z: (box.min.z + box.max.z) / 2,
    },
    turn: 0.5,
    tilt: 0.85,
    distance: Math.max((radius / Math.sin(narrow)) * 1.02, DISTANCE.min),
  };
}

/**
 * Standing in a space, in the place and direction from which most of it is seen: tries the corners
 * and looks across the longest free line.
 */
export function insidePose(
  outline: readonly { x: number; z: number }[],
  floor: number,
  ceiling: number,
): Pose {
  const xs = outline.map((p) => p.x);
  const zs = outline.map((p) => p.z);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
  const spots: { x: number; z: number }[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i += 1) {
    for (let j = 0; j <= steps; j += 1) {
      const p = { x: x0 + ((x1 - x0) * i) / steps, z: z0 + ((z1 - z0) * j) / steps };
      if (roomy(p, outline, 0.35)) spots.push(p);
    }
  }
  const first = spots[0] ?? { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  let best = { from: first, to: { x: first.x, z: first.z - 1 }, length: 0 };
  for (const from of spots) {
    for (const to of spots) {
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      if (length <= best.length) continue;
      const free = [0.25, 0.5, 0.75].every((t) =>
        roomy({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }, outline, 0.1),
      );
      // Ties go to the view towards the top of the plan, as it is read.
      if (free && (length > best.length + 0.01 || to.z < best.to.z)) best = { from, to, length };
    }
  }
  return {
    mode: "inside",
    anchor: { x: best.from.x, y: floor + Math.min(EYE_HEIGHT, ceiling * 0.7), z: best.from.z },
    turn: Math.atan2(best.from.x - best.to.x, best.from.z - best.to.z),
    tilt: -0.08,
    distance: 1,
  };
}
