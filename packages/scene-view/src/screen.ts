import type { Vec } from "./orbit.ts";

/** Rectangle in CSS pixels from the top left corner of the view. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Look {
  readonly position: Vec;
  readonly target: Vec;
  /** Vertical angle of view. */
  readonly fov_deg: number;
  readonly width: number;
  readonly height: number;
}

/** Nothing closer than this to the eye is on the screen, metres. */
const NEAR = 0.05;

/**
 * Where a box of the model is on the screen, cut at its borders. `null` when it is out of view: to a
 * side, or behind the person.
 */
export function screenBox({ min, max }: { min: Vec; max: Vec }, look: Look): ScreenBox | null {
  const { position: eye, target, fov_deg, width, height } = look;
  const ahead = unit({ x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z });
  // Looking straight down there is no horizon to go by: the top of the plan is up.
  const side = cross(ahead, { x: 0, y: 1, z: 0 });
  const right = Math.hypot(side.x, side.y, side.z) < 1e-6 ? { x: 1, y: 0, z: 0 } : unit(side);
  const up = cross(right, ahead);
  const focal = height / 2 / Math.tan((fov_deg * Math.PI) / 360);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const p = {
      x: (i & 1 ? max : min).x - eye.x,
      y: (i & 2 ? max : min).y - eye.y,
      z: (i & 4 ? max : min).z - eye.z,
    };
    return { x: dot(p, right), y: dot(p, up), z: dot(p, ahead) };
  });
  const seen = corners.filter((p) => p.z >= NEAR);
  // Edges that go past the eye count up to where they leave the view.
  corners.forEach((p, i) => {
    for (const bit of [1, 2, 4]) {
      const q = corners[i | bit] as Vec;
      if (i & bit || p.z >= NEAR === q.z >= NEAR) continue;
      const t = (NEAR - p.z) / (q.z - p.z);
      seen.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: NEAR });
    }
  });
  if (seen.length === 0) return null;
  const xs = seen.map((p) => width / 2 + (p.x / p.z) * focal);
  const ys = seen.map((p) => height / 2 - (p.y / p.z) * focal);
  const [left, top] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))];
  const [far, low] = [Math.min(width, Math.max(...xs)), Math.min(height, Math.max(...ys))];
  return far > left && low > top ? { left, top, width: far - left, height: low - top } : null;
}

const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec, b: Vec): Vec => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
function unit(v: Vec): Vec {
  const length = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}
