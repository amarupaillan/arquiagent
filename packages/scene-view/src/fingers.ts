/** What fingers, the mouse and the pencil do on the screen, without knowing what they touch. */

export interface Touch {
  readonly id: number;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly time: number;
  /** Second button or shift: moves the view instead of turning it. */
  readonly slide?: boolean;
}

export type Gesture =
  | { readonly kind: "turn" | "slide"; readonly dx: number; readonly dy: number }
  | { readonly kind: "pinch"; readonly dx: number; readonly dy: number; readonly scale: number };

/** Less than this is a tap that trembled, px. */
const TREMBLE = 8;
/** The hand leaves the glass a little after the pencil does, ms. */
const PALM_AFTER = 400;

/**
 * The pencil picks and draws: it never turns the view, and while it is down the hand that rests on the
 * glass does nothing.
 */
export class Fingers {
  private readonly down = new Map<number, Touch>();
  private press: { readonly at: Touch; moved: boolean } | undefined;
  private pen: number | undefined;
  private penUntil = -Infinity;

  start(touch: Touch): void {
    if (touch.type === "pen") {
      // The hand usually lands before the pencil.
      for (const [id, other] of this.down) if (other.type === "touch") this.down.delete(id);
      this.pen = touch.id;
      this.press = undefined;
    } else if (this.isPalm(touch)) return;
    this.down.set(touch.id, touch);
    this.press = this.down.size === 1 ? { at: touch, moved: false } : undefined;
  }

  move(touch: Touch): Gesture | undefined {
    const before = this.down.get(touch.id);
    if (before === undefined) return undefined;
    const { press } = this;
    if (press && Math.hypot(touch.x - press.at.x, touch.y - press.at.y) > TREMBLE)
      press.moved = true;
    const other = [...this.down.values()].find((t) => t.id !== touch.id);
    this.down.set(touch.id, touch);
    if (touch.type === "pen" || press?.moved === false) return undefined;
    const [dx, dy] = [touch.x - before.x, touch.y - before.y];
    if (other === undefined) return { kind: touch.slide ? "slide" : "turn", dx, dy };
    const spread = (t: Touch): number => Math.max(20, Math.hypot(t.x - other.x, t.y - other.y));
    return { kind: "pinch", dx: dx / 2, dy: dy / 2, scale: spread(touch) / spread(before) };
  }

  /** Whether it was a tap. */
  end(touch: Touch, cancelled = false): boolean {
    if (touch.id === this.pen) {
      this.pen = undefined;
      this.penUntil = touch.time + PALM_AFTER;
    }
    if (!this.down.delete(touch.id)) return false;
    const { press } = this;
    if (press === undefined || press.at.id !== touch.id) return false;
    this.press = undefined;
    return !press.moved && !cancelled;
  }

  private isPalm(touch: Touch): boolean {
    return touch.type === "touch" && (this.pen !== undefined || touch.time < this.penUntil);
  }
}
