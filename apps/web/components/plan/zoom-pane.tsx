"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { MinusIcon, PlusIcon } from "./icons";

const MAX_ZOOM = 6;
/** Sin más giros de la rueda por este rato, el gesto terminó, ms. */
const WHEEL_IDLE_MS = 160;

/** Un gesto de acercar en curso: solo se mueve la imagen ya dibujada. */
interface Live {
  /** Zoom y recorrido al empezar. */
  from: number;
  scrolled: { left: number; top: number };
  /** El punto del dibujo que partió bajo los dedos, px del contenido. */
  held: { x: number; y: number };
  /** Cómo va a quedar al soltar. */
  zoom: number;
  left: number;
  top: number;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

function unmoved(box: HTMLElement): void {
  delete box.dataset.zooming;
  const content = box.firstElementChild as HTMLElement | null;
  if (content) content.style.transform = content.style.willChange = "";
}

export interface Zoom {
  /** Se pone como `ref` del marco: el gesto y la medida se conectan cuando el marco aparece. */
  frame: (node: HTMLDivElement | null) => void;
  zoom: number;
  max: number;
  /** Tamaño visible del marco, en px: sirve para que la letra del plano nunca quede chica. */
  size: { width: number; height: number };
  /** Cuánto se ha recorrido el marco, px. */
  scroll: { left: number; top: number };
  /** Recorre el marco, como arrastrar el papel. */
  pan: (dx: number, dy: number) => void;
  zoomTo: (next: number, at?: { x: number; y: number }) => void;
  /** Deja al medio del marco un punto del dibujo, dado como fracción de su ancho y su alto. */
  center: (next: number, rx: number, ry: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

/**
 * Estado del zoom de un marco. Los botones viven fuera del dibujo (en la barra de la lámina), así
 * nunca tapan una cota; aquí queda el gesto de dos dedos y Ctrl con la rueda.
 */
export function useZoom(
  max = MAX_ZOOM,
  /** La rueda sola también agranda, para dibujos donde lo normal es acercarse. */
  plainWheel = false,
): Zoom {
  const frame = useRef<HTMLDivElement | null>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => {
    frame.current = node;
    setElement(node);
  }, []);
  const focus = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scroll, setScroll] = useState({ left: 0, top: 0 });
  const current = useRef(1);
  const live = useRef<Live | null>(null);
  /** Dónde recorrer apenas se dibuje el zoom que dejó el gesto. */
  const landing = useRef<{ left: number; top: number } | null>(null);

  const zoomTo = useCallback(
    (next: number, at?: { x: number; y: number }) => {
      const box = frame.current;
      if (!box) return;
      live.current = null;
      unmoved(box);
      const rect = box.getBoundingClientRect();
      const x = at ? at.x - rect.left : box.clientWidth / 2;
      const y = at ? at.y - rect.top : box.clientHeight / 2;
      // Lo que está bajo los dedos se queda bajo los dedos.
      focus.current = {
        x,
        y,
        rx: (box.scrollLeft + x) / box.scrollWidth,
        ry: (box.scrollTop + y) / box.scrollHeight,
      };
      current.current = Math.min(max, Math.max(1, next));
      setZoom(current.current);
    },
    [max],
  );

  const center = useCallback(
    (next: number, rx: number, ry: number) => {
      const box = frame.current;
      if (!box) return;
      const [x, y] = [box.clientWidth / 2, box.clientHeight / 2];
      const before = current.current;
      current.current = Math.min(max, Math.max(1, next));
      focus.current = { x, y, rx, ry };
      setZoom(current.current);
      // Con el mismo zoom no se vuelve a dibujar: se recorre aquí mismo.
      if (before === current.current) {
        box.scrollTo(rx * box.scrollWidth - x, ry * box.scrollHeight - y);
      }
    },
    [max],
  );

  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    const land = landing.current;
    if (land) {
      landing.current = null;
      unmoved(box);
      box.scrollLeft = land.left;
      box.scrollTop = land.top;
      return;
    }
    const point = focus.current;
    if (!point) return;
    box.scrollLeft = point.rx * box.scrollWidth - point.x;
    box.scrollTop = point.ry * box.scrollHeight - point.y;
  }, [zoom]);

  useEffect(() => {
    const box = element;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: box.clientWidth, height: box.clientHeight });
    });
    observer.observe(box);
    const scrolled = (): void => setScroll({ left: box.scrollLeft, top: box.scrollTop });
    box.addEventListener("scroll", scrolled, { passive: true });
    // Mientras dura el gesto no se vuelve a dibujar el plano: se agranda la imagen que ya está, que es
    // inmediato aunque tenga cientos de equipos. Al soltar se dibuja una vez, con sus nombres.
    const inBox = (at: { x: number; y: number }): { x: number; y: number } => {
      const rect = box.getBoundingClientRect();
      return { x: at.x - rect.left, y: at.y - rect.top };
    };
    const begin = (at: { x: number; y: number }): Live => {
      const { x, y } = inBox(at);
      const scrolled = { left: box.scrollLeft, top: box.scrollTop };
      const from = current.current;
      return {
        from,
        scrolled,
        held: { x: scrolled.left + x, y: scrolled.top + y },
        zoom: from,
        ...scrolled,
      };
    };
    const stretch = (next: number, at: { x: number; y: number }): void => {
      const gesture = live.current;
      const content = box.firstElementChild as HTMLElement | null;
      if (!gesture || !content) return;
      const { x, y } = inBox(at);
      gesture.zoom = clamp(next, 1, max);
      const by = gesture.zoom / gesture.from;
      // Los mismos topes que tendrá el recorrido al soltar: la imagen no salta.
      gesture.left = clamp(gesture.held.x * by - x, 0, box.clientWidth * (gesture.zoom - 1));
      gesture.top = clamp(gesture.held.y * by - y, 0, box.clientHeight * (gesture.zoom - 1));
      const dx = gesture.scrolled.left - gesture.left;
      const dy = gesture.scrolled.top - gesture.top;
      box.dataset.zooming = "";
      content.style.transformOrigin = "0 0";
      content.style.willChange = "transform";
      content.style.transform = `translate(${dx}px, ${dy}px) scale(${by})`;
    };
    const settle = (): void => {
      const gesture = live.current;
      live.current = null;
      if (!gesture) return;
      if (gesture.zoom === current.current) {
        unmoved(box);
        box.scrollTo(gesture.left, gesture.top);
        return;
      }
      current.current = gesture.zoom;
      landing.current = { left: gesture.left, top: gesture.top };
      setZoom(gesture.zoom);
    };
    let pinch = 0;
    const spread = (touches: TouchList): { distance: number; x: number; y: number } | null => {
      const [a, b] = [touches[0], touches[1]];
      if (!a || !b) return null;
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
      };
    };
    const start = (event: TouchEvent): void => {
      const now = spread(event.touches);
      if (!now) return;
      pinch = now.distance;
      live.current = begin(now);
    };
    const move = (event: TouchEvent): void => {
      const now = spread(event.touches);
      if (!live.current || !now || pinch === 0) return;
      event.preventDefault();
      stretch(live.current.from * (now.distance / pinch), now);
    };
    const end = (event: TouchEvent): void => {
      if (event.touches.length >= 2 || pinch === 0) return;
      pinch = 0;
      settle();
    };
    let idle: ReturnType<typeof setTimeout> | undefined;
    const wheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !plainWheel) return;
      event.preventDefault();
      const at = { x: event.clientX, y: event.clientY };
      live.current ??= begin(at);
      stretch(live.current.zoom * Math.exp(-event.deltaY / (event.ctrlKey ? 200 : 500)), at);
      clearTimeout(idle);
      idle = setTimeout(settle, WHEEL_IDLE_MS);
    };
    box.addEventListener("touchstart", start, { passive: true });
    box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("touchend", end, { passive: true });
    box.addEventListener("touchcancel", end, { passive: true });
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", scrolled);
      box.removeEventListener("touchstart", start);
      box.removeEventListener("touchmove", move);
      box.removeEventListener("touchend", end);
      box.removeEventListener("touchcancel", end);
      clearTimeout(idle);
      box.removeEventListener("wheel", wheel);
    };
  }, [element, max, plainWheel]);

  const pan = useCallback((dx: number, dy: number) => frame.current?.scrollBy(dx, dy), []);

  return {
    frame: attach,
    zoom,
    max,
    size,
    scroll,
    pan,
    zoomTo,
    center,
    zoomIn: () => zoomTo(current.current * 1.5),
    zoomOut: () => zoomTo(current.current / 1.5),
  };
}

/** Marco que se agranda con dos dedos o con Ctrl y la rueda. Se recorre arrastrando. */
export function ZoomPane({
  label,
  attach,
  zoom,
  focusable = true,
  children,
}: {
  label: string;
  /** false: lo de adentro ya recibe el foco. */
  focusable?: boolean;
  /** `frame` de `useZoom`. */
  attach: (node: HTMLDivElement | null) => void;
  zoom: number;
  children: ReactNode;
}) {
  const size = `${zoom * 100}%`;
  return (
    <div
      ref={attach}
      tabIndex={focusable ? 0 : undefined}
      aria-label={label}
      role="group"
      className="focus-visible:outline-ring h-full min-h-0 w-full min-w-0 overflow-auto overscroll-contain [overflow-anchor:none] [touch-action:pan-x_pan-y] focus-visible:outline-3 focus-visible:-outline-offset-3"
    >
      <div className="relative" style={{ width: size, height: size }}>
        {children}
      </div>
    </div>
  );
}

/** Botones − y + de un marco, para la barra de la lámina. */
export function ZoomControls({ label, zoom }: { label: string; zoom: Zoom }) {
  const name = label.toLowerCase();
  return (
    <div
      role="group"
      aria-label={`Zoom del ${name}`}
      className="glass flex shrink-0 items-center overflow-hidden rounded-lg"
    >
      <ZoomButton label={`Achicar ${name}`} disabled={zoom.zoom <= 1} onPress={zoom.zoomOut}>
        <MinusIcon />
      </ZoomButton>
      <span className="text-ink-soft min-w-10 text-center text-sm tabular-nums">
        {Math.round(zoom.zoom * 100)}%
      </span>
      <ZoomButton label={`Agrandar ${name}`} disabled={zoom.zoom >= zoom.max} onPress={zoom.zoomIn}>
        <PlusIcon />
      </ZoomButton>
    </div>
  );
}

function ZoomButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
      className="hover:bg-paper-deep flex size-12 items-center justify-center disabled:opacity-35"
    >
      {children}
    </button>
  );
}
