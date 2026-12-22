import type { Point } from "../geometry";

/** Menos que esto es un toque que tembló, px. */
const TREMBLE_PX = 6;

export interface Tracking {
  /** Empezó a correr: ya no es un toque. */
  onStart: () => void;
  onMove: (at: Point) => void;
  onDrop: () => void;
  onCancel: () => void;
  onTap?: () => void;
}

/**
 * Sigue a un dedo, lápiz o mouse desde que se apoya hasta que se levanta, en toda la ventana. Un segundo
 * dedo cancela: la persona quiere agrandar. Con el lápiz no, porque ese segundo dedo es la mano apoyada.
 * En los dos casos no es un toque para lo que está debajo. Devuelve cómo dejar de seguirlo.
 */
export function track(
  first: Pick<PointerEvent, "pointerId" | "pointerType" | "clientX" | "clientY">,
  hooks: Tracking,
  view: EventTarget = window,
): () => void {
  const stop = new AbortController();
  const pen = first.pointerType === "pen";
  let moved = false;
  const end = (what: (() => void) | undefined): void => {
    stop.abort();
    what?.();
  };
  const listen = (names: string, act: (event: PointerEvent) => void): void => {
    for (const name of names.split(" ")) {
      view.addEventListener(name, (event) => act(event as PointerEvent), {
        signal: stop.signal,
        capture: true,
        passive: false,
      });
    }
  };
  listen("pointermove", (event) => {
    if (event.pointerId !== first.pointerId) {
      if (pen) event.stopPropagation();
      return;
    }
    const away = Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY);
    if (!moved && away <= TREMBLE_PX) return;
    if (!moved) hooks.onStart();
    moved = true;
    hooks.onMove({ x: event.clientX, y: event.clientY });
  });
  listen("pointerup", (event) => {
    if (event.pointerId === first.pointerId) end(moved ? hooks.onDrop : hooks.onTap);
  });
  listen("pointercancel", (event) => {
    if (event.pointerId === first.pointerId) end(moved ? hooks.onCancel : undefined);
  });
  listen("pointerdown", (event) => {
    if (event.pointerId === first.pointerId) return;
    event.stopPropagation();
    if (!pen) end(moved ? hooks.onCancel : undefined);
  });
  // Para Safari el lápiz y la mano apoyada son dos dedos: movería y agrandaría el plano.
  listen("touchstart touchmove", (event) => {
    if (!pen) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  });
  return () => stop.abort();
}
