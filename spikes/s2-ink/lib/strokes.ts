import { getStroke } from "perfect-freehand";

// Raw ink sample in plan coordinates (mm). Original data is kept; the outline is derived.
export type InkPoint = {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly t: number;
};

export type Stroke = {
  readonly id: number;
  readonly points: readonly InkPoint[];
  // Samples that came from getCoalescedEvents (0 when the fallback was used).
  readonly coalescedCount: number;
};

export const INK_OPTIONS = {
  size: 60,
  thinning: 0.5,
  smoothing: 0.5,
  streamline: 0.5,
  simulatePressure: false,
};

export type Outline = readonly (readonly [number, number])[];

export function outlineOf(points: readonly InkPoint[], options = INK_OPTIONS): Outline {
  const input: number[][] = points.map((p) => [p.x, p.y, p.pressure]);
  return getStroke(input, options) as unknown as Outline;
}

// In-progress stroke plus commit / cancel / undo. Pure state, no DOM.
export class InkSession {
  private live: { points: InkPoint[]; coalesced: number } | null = null;
  private committed: Stroke[] = [];
  private nextId = 1;
  private cancelledCount = 0;
  private undoneCount = 0;

  get strokes(): readonly Stroke[] {
    return this.committed;
  }

  get livePoints(): readonly InkPoint[] | null {
    return this.live ? this.live.points : null;
  }

  get cancelled(): number {
    return this.cancelledCount;
  }

  get undone(): number {
    return this.undoneCount;
  }

  begin(point: InkPoint): void {
    // A new stroke while one is active means the previous pointer-up was lost: drop it.
    if (this.live) this.cancel();
    this.live = { points: [point], coalesced: 0 };
  }

  append(points: readonly InkPoint[], extra: { coalesced: number }): void {
    if (!this.live) return;
    this.live.points.push(...points);
    this.live.coalesced += extra.coalesced;
  }

  // Pointer up: commit the stroke.
  end(): Stroke | null {
    if (!this.live) return null;
    const stroke: Stroke = {
      id: this.nextId++,
      points: this.live.points,
      coalescedCount: this.live.coalesced,
    };
    this.live = null;
    this.committed.push(stroke);
    return stroke;
  }

  // Pointer cancel (system gesture, lost capture): discard, never commit.
  cancel(): void {
    if (this.live) {
      this.cancelledCount += 1;
      this.live = null;
    }
  }

  undo(): Stroke | undefined {
    const last = this.committed.pop();
    if (last) this.undoneCount += 1;
    return last;
  }
}
