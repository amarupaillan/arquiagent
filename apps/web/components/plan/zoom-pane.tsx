"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { MinusIcon, PlusIcon } from "./icons";

const MAX_ZOOM = 6;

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

  const zoomTo = useCallback(
    (next: number, at?: { x: number; y: number }) => {
      const box = frame.current;
      if (!box) return;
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
    const point = focus.current;
    if (!box || !point) return;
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
    let pinch: { distance: number; zoom: number } | null = null;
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
      pinch = now ? { distance: now.distance, zoom: current.current } : null;
    };
    const move = (event: TouchEvent): void => {
      const now = spread(event.touches);
      if (!pinch || !now) return;
      event.preventDefault();
      zoomTo(pinch.zoom * (now.distance / pinch.distance), now);
    };
    const wheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !plainWheel) return;
      event.preventDefault();
      zoomTo(current.current * Math.exp(-event.deltaY / (event.ctrlKey ? 200 : 500)), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    box.addEventListener("touchstart", start, { passive: true });
    box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", scrolled);
      box.removeEventListener("touchstart", start);
      box.removeEventListener("touchmove", move);
      box.removeEventListener("wheel", wheel);
    };
  }, [element, zoomTo, plainWheel]);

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
      className="focus-visible:outline-ring h-full min-h-0 w-full min-w-0 overflow-auto overscroll-contain [touch-action:pan-x_pan-y] focus-visible:outline-3 focus-visible:-outline-offset-3"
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
