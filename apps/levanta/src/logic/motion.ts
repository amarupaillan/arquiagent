export interface Axes {
  x: number;
  y: number;
  z: number;
}

/** What the phone says about how it moves, in its own axes: x right, y up, z out of the screen. */
export interface MotionSample {
  /** Points to the floor. Any length. */
  down: Axes;
  /** Degrees per second around each axis. */
  rate: Axes;
  /** Seconds. */
  at: number;
}

export interface Aim {
  /**
   * Degrees to the right since the turn started. It comes from adding up the gyroscope, not from the
   * compass, which steel kitchens throw off: it says nothing after the app closes.
   */
  heading: number;
  /** Degrees below the horizon that the back camera looks: 0 at a wall, 90 at the floor. */
  below: number;
  /** Degrees per second, in any direction. */
  speed: number;
  at: number;
}

interface Triple {
  alpha: number;
  beta: number;
  gamma: number;
}

/**
 * expo-sensors 58 gives `rotationRate` in a different order on each phone: on iOS alpha is z and
 * gamma is x (DeviceMotionModule.swift), on Android alpha is x and gamma is z (DeviceMotionModule.kt).
 * Gravity does come the same from both: towards the floor.
 */
export function readSample(
  os: string,
  event: {
    acceleration: Axes | null;
    accelerationIncludingGravity: Axes | null;
    rotationRate: Triple | null;
  },
  at: number,
): MotionSample | null {
  const { acceleration: own, accelerationIncludingGravity: all, rotationRate: rate } = event;
  if (!all || !rate) return null;
  const down = {
    x: all.x - (own?.x ?? 0),
    y: all.y - (own?.y ?? 0),
    z: all.z - (own?.z ?? 0),
  };
  if (Math.hypot(down.x, down.y, down.z) < 1) return null;
  const { alpha, beta, gamma } = rate;
  return {
    down,
    rate: os === "ios" ? { x: gamma, y: beta, z: alpha } : { x: alpha, y: beta, z: gamma },
    at,
  };
}

/** Longer without news than this and nobody knows how much the phone turned meanwhile. */
const MAX_GAP_S = 1;

/** null: the thread was lost and a new turn has to start. */
export function follow(aim: Aim | null, { down, rate, at }: MotionSample): Aim | null {
  const size = Math.hypot(down.x, down.y, down.z);
  const [x, y, z] = [down.x / size, down.y / size, down.z / size];
  const elapsed = aim ? at - aim.at : 0;
  if (elapsed > MAX_GAP_S || elapsed < 0) return null;
  const right = rate.x * x + rate.y * y + rate.z * z;
  return {
    heading: ((((aim?.heading ?? 0) + right * elapsed) % 360) + 360) % 360,
    below: (Math.asin(Math.max(-1, Math.min(1, -z))) * 180) / Math.PI,
    speed: Math.hypot(rate.x, rate.y, rate.z),
    at,
  };
}
