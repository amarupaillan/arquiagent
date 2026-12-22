/**
 * Exposure of a picture, as a camera in automatic would set it: neutral, with no look of its own.
 * Works on the pixels already shown (sRGB bytes), so it is the same for the live view and the photo.
 */

/** Where the average of an interior picture should be: bright, without burning the walls. */
export const MIDDLE = 0.68;

/** Average brightness as it is seen, 0 to 1. The brightest twentieth (lamps, windows) does not count. */
export function brightness(rgba: ArrayLike<number>): number {
  const values: number[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]] as [number, number, number];
    values.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  }
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  const kept = values.slice(0, Math.max(1, Math.floor(values.length * 0.95)));
  return kept.reduce((sum, v) => sum + v, 0) / kept.length;
}

/** The exposure to try next. Goes part of the way: the curve of the film is not a straight line. */
export function nextExposure(now: number, seen: number, goal = MIDDLE): number {
  const linear = (v: number): number => Math.max(0.002, v) ** 2.2;
  const step = Math.min(4, Math.max(0.25, linear(goal) / linear(seen)));
  return Math.min(20, Math.max(0.02, now * step ** 0.8));
}

export const isRight = (seen: number, goal = MIDDLE): boolean => Math.abs(seen - goal) < 0.02;
