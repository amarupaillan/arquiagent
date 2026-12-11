// Pointer routing rules for the ink spike.
// - pen   -> draws
// - mouse -> draws (desktop test aid only; NOT representative of Apple Pencil)
// - touch -> navigates (one finger pans, two fingers pinch-zoom), unless a pen
//            is in contact or was in contact very recently (palm rejection heuristic).

export type PointerKind = "pen" | "touch" | "mouse" | "other";

export type Route = "ink" | "navigate" | "ignore";

export const PALM_REJECTION_WINDOW_MS = 800;

export function toPointerKind(pointerType: string): PointerKind {
  if (pointerType === "pen" || pointerType === "touch" || pointerType === "mouse") return pointerType;
  return "other";
}

export function routeFor(
  kind: PointerKind,
  state: { penDown: boolean; lastPenUpAt: number | null },
  now: number,
): Route {
  if (kind === "pen" || kind === "mouse") return "ink";
  if (kind === "touch") {
    const penRecent = state.lastPenUpAt !== null && now - state.lastPenUpAt < PALM_REJECTION_WINDOW_MS;
    return state.penDown || penRecent ? "ignore" : "navigate";
  }
  return "ignore";
}

// Minimal structural type so the fallback logic is testable without a DOM.
export type CoalescingSource<E> = {
  getCoalescedEvents?: () => ArrayLike<E> | undefined | null;
  getPredictedEvents?: () => ArrayLike<E> | undefined | null;
};

export type Expanded<E> = { events: E[]; fallback: boolean };

// getCoalescedEvents is missing on some engines and may return [] for synthetic
// events. In both cases fall back to the event itself so no sample is lost.
export function coalescedOf<E>(event: E & CoalescingSource<E>): Expanded<E> {
  const fn = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents : null;
  const list = fn ? fn.call(event) : null;
  if (!list || list.length === 0) return { events: [event], fallback: true };
  return { events: Array.from(list), fallback: false };
}

// Predicted events are preview-only. Never committed to the stroke.
export function predictedOf<E>(event: E & CoalescingSource<E>): E[] {
  const fn = typeof event.getPredictedEvents === "function" ? event.getPredictedEvents : null;
  const list = fn ? fn.call(event) : null;
  return list ? Array.from(list) : [];
}
