import { MAX_PHOTOS } from "./coverage.ts";
import type { Aim } from "./motion.ts";
import type { Flaw } from "./quality.ts";

/** Milliseconds, unless they say otherwise. Starting points, not proven in a real kitchen yet. */
export const PACE = {
  /** Between two photos, at least. */
  every: 1_200,
  /** Waiting for a still moment, at most: then it takes it and the photo is judged like any other. */
  patience: 3_000,
  /** Degrees per second that count as still. */
  still: 20,
  /** A notice about a bad photo stays this long. */
  notice: 3_000,
  /** "Esa ya la tengo" only after this many in a row. */
  repeated: 3,
} as const;

export type Stop = "person" | "app_left" | "no_space" | "camera" | "full";

export interface Shooting {
  running: boolean;
  /** Why it stopped by itself. */
  stop: Stop | null;
  /** When the last photo was asked for. */
  last: number;
  busy: boolean;
  notice: { flaw: Flaw; until: number } | null;
  sameInARow: number;
}

export const ready: Shooting = {
  running: false,
  stop: null,
  last: 0,
  busy: false,
  notice: null,
  sameInARow: 0,
};

export type Event =
  | { type: "start"; now: number; photos: number }
  | { type: "stop"; why: Stop }
  | { type: "shoot"; now: number }
  | { type: "kept"; photos: number }
  | { type: "discarded"; flaw: Flaw; now: number }
  /** The shot came to nothing: neither good nor bad. */
  | { type: "missed" }
  | { type: "tick"; now: number };

/** Whether to take a photo right now, without anybody touching anything. */
export function shouldShoot(
  state: Shooting,
  aim: Aim | null,
  now: number,
  every: number = PACE.every,
): boolean {
  if (!state.running || state.busy) return false;
  const waited = now - state.last;
  if (waited < every) return false;
  return !aim || aim.speed <= PACE.still || waited >= PACE.patience;
}

export function next(state: Shooting, event: Event): Shooting {
  switch (event.type) {
    case "start":
      return event.photos >= MAX_PHOTOS
        ? { ...ready, stop: "full" }
        : // The first one waits its turn: the person is still raising the phone.
          { ...ready, running: true, last: event.now, busy: state.busy };
    case "stop":
      return { ...state, running: false, stop: event.why, notice: null };
    case "shoot":
      return { ...state, busy: true, last: event.now };
    case "kept": {
      // The one about the light was waiting for this. The others stay their time, to be read.
      const notice = state.notice?.until === Infinity ? null : state.notice;
      const kept = { ...state, busy: false, sameInARow: 0, notice };
      return event.photos >= MAX_PHOTOS ? { ...kept, running: false, stop: "full" } : kept;
    }
    case "discarded": {
      const sameInARow = event.flaw === "same" ? state.sameInARow + 1 : 0;
      // Standing still for a moment is not a mistake.
      const quiet = event.flaw === "same" && sameInARow < PACE.repeated;
      return {
        ...state,
        busy: false,
        sameInARow,
        notice:
          quiet || !state.running
            ? state.notice
            : {
                flaw: event.flaw,
                // Light does not fix itself: it stays until a photo comes out well.
                until: event.flaw === "dark" ? Infinity : event.now + PACE.notice,
              },
      };
    }
    case "missed":
      return { ...state, busy: false };
    case "tick":
      return state.notice && event.now >= state.notice.until ? { ...state, notice: null } : state;
  }
}
