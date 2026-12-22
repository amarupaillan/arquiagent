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
  /** What is held goes to this place of the screen. */
  | { readonly kind: "carry"; readonly x: number; readonly y: number }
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
  private grip: number | undefined;
  /** Its hold was taken away: it does nothing until it is lifted. */
  private idle: number | undefined;
  private resting = false;

  /** Which finger, pencil or mouse holds a piece. */
  get held(): number | undefined {
    return this.grip;
  }

  /** `holds`: it landed on a piece that can be carried. */
  start(touch: Touch, holds = false): void {
    if (this.resting) return;
    if (touch.type === "pen") {
      // The hand usually lands before the pencil.
      for (const [id, other] of this.down) if (other.type === "touch") this.down.delete(id);
      this.pen = touch.id;
      this.press = undefined;
    } else if (this.isPalm(touch)) return;
    this.down.set(touch.id, touch);
    const alone = this.down.size === 1;
    this.press = alone ? { at: touch, moved: false } : undefined;
    this.grip = alone && holds ? touch.id : undefined;
    this.idle = undefined;
  }

  /**
   * While something placed on top of the view is being used, the rest of the hand does nothing here.
   * What was already on the glass has to be lifted first.
   */
  rest(on: boolean): void {
    this.resting = on;
    if (!on) return;
    this.down.clear();
    this.press = undefined;
    this.grip = undefined;
  }

  /** Lets go of what is held, without lifting the finger. */
  release(): void {
    this.idle = this.grip ?? this.idle;
    this.grip = undefined;
  }

  move(touch: Touch): Gesture | undefined {
    const before = this.down.get(touch.id);
    if (before === undefined) return undefined;
    const { press } = this;
    if (press && Math.hypot(touch.x - press.at.x, touch.y - press.at.y) > TREMBLE)
      press.moved = true;
    const other = [...this.down.values()].find((t) => t.id !== touch.id);
    this.down.set(touch.id, touch);
    if (press?.moved === false || touch.id === this.idle) return undefined;
    if (touch.id === this.grip) return { kind: "carry", x: touch.x, y: touch.y };
    if (touch.type === "pen") return undefined;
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
    if (touch.id === this.grip) this.grip = undefined;
    if (touch.id === this.idle) this.idle = undefined;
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
