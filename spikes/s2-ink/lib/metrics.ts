// Automated, in-browser metrics. These are NOT physical Apple Pencil measurements.

export class FrameCounter {
  private stamps: number[] = [];
  private lastRate = 0;

  constructor(private readonly windowMs = 1000) {}

  // Call once per animation frame.
  tick(now: number): number {
    this.stamps.push(now);
    const cutoff = now - this.windowMs;
    while (this.stamps.length > 0 && (this.stamps[0] ?? 0) < cutoff) this.stamps.shift();
    const first = this.stamps[0];
    if (first === undefined || this.stamps.length < 2) {
      this.lastRate = 0;
    } else {
      const span = now - first;
      this.lastRate = span > 0 ? ((this.stamps.length - 1) * 1000) / span : 0;
    }
    return this.lastRate;
  }

  // Last computed frames-per-second, without advancing the counter.
  get rate(): number {
    return this.lastRate;
  }
}

export type Summary = { count: number; mean: number; min: number; max: number; p50: number };

export function summarize(values: readonly number[]): Summary | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const p50 = sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return {
    count: sorted.length,
    mean: sum / sorted.length,
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    p50,
  };
}
