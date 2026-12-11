"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { MinusIcon, PlusIcon } from "./icons";

const MAX_ZOOM = 6;
const clamp = (value: number): number => Math.min(MAX_ZOOM, Math.max(1, value));

/** Marco que se agranda con dos dedos, con los botones o con Ctrl y la rueda. Se recorre arrastrando. */
export function ZoomPane({ label, children }: { label: string; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const focus = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const current = useRef(1);

  const zoomTo = useCallback((next: number, at?: { x: number; y: number }) => {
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
    current.current = clamp(next);
    setZoom(current.current);
  }, []);

  useLayoutEffect(() => {
    const box = frame.current;
    const point = focus.current;
    if (!box || !point) return;
    box.scrollLeft = point.rx * box.scrollWidth - point.x;
    box.scrollTop = point.ry * box.scrollHeight - point.y;
  }, [zoom]);

  useEffect(() => {
    const box = frame.current;
    if (!box) return;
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
      if (!event.ctrlKey) return;
      event.preventDefault();
      zoomTo(current.current * Math.exp(-event.deltaY / 200), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    box.addEventListener("touchstart", start, { passive: true });
    box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      box.removeEventListener("touchstart", start);
      box.removeEventListener("touchmove", move);
      box.removeEventListener("wheel", wheel);
    };
  }, [zoomTo]);

  const size = `${zoom * 100}%`;
  return (
    <div className="relative h-full min-h-0 w-full min-w-0">
      <div
        ref={frame}
        tabIndex={0}
        aria-label={label}
        role="group"
        className="focus-visible:outline-ring h-full w-full overflow-auto overscroll-contain [touch-action:pan-x_pan-y] focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <div className="relative" style={{ width: size, height: size }}>
          {children}
        </div>
      </div>
      <div className="border-line bg-sheet absolute right-3 bottom-3 flex overflow-hidden rounded-lg border">
        <ZoomButton
          label={`Achicar ${label.toLowerCase()}`}
          disabled={zoom <= 1}
          onPress={() => zoomTo(current.current / 1.5)}
        >
          <MinusIcon />
        </ZoomButton>
        <ZoomButton
          label={`Agrandar ${label.toLowerCase()}`}
          disabled={zoom >= MAX_ZOOM}
          onPress={() => zoomTo(current.current * 1.5)}
        >
          <PlusIcon />
        </ZoomButton>
      </div>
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
      className="hover:bg-accent border-line flex size-12 items-center justify-center not-first:border-l disabled:opacity-35"
    >
      {children}
    </button>
  );
}
