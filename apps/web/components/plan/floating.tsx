"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import type { Box } from "./geometry";
import { placeBeside, type Spot } from "./placement";

const covers = (spot: Spot, size: { width: number; height: number }, piece: Box): boolean =>
  spot.left < piece.x1 &&
  spot.left + size.width > piece.x0 &&
  spot.top < piece.y1 &&
  spot.top + size.height > piece.y0;

/**
 * Tarjeta que flota junto a una pieza sin taparla. `hold`: se queda donde apareció aunque la pieza se
 * mueva; un teclado que se corre bajo el dedo hace apretar otra cosa.
 */
export function Floating({
  beside,
  frame,
  hold = false,
  label,
  className = "",
  children,
}: {
  beside: Box;
  frame: { width: number; height: number };
  hold?: boolean;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<(Spot & { frame: string }) | null>(null);
  const { x0, y0, x1, y1 } = beside;
  const key = `${frame.width}x${frame.height}`;

  useLayoutEffect(() => {
    const node = card.current;
    if (!node) return;
    const place = (): void => {
      setSpot((before) => {
        const size = { width: node.offsetWidth, height: node.offsetHeight };
        // Se queda quieta mientras no tape la pieza que se está corriendo.
        if (hold && before?.frame === key && !covers(before, size, { x0, y0, x1, y1 })) {
          return before;
        }
        const next = placeBeside({ x0, y0, x1, y1 }, size, frame);
        const same = before?.left === next.left && before.top === next.top && before.frame === key;
        return same ? before : { ...next, frame: key };
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
  }, [x0, y0, x1, y1, frame, key, hold]);

  // Al cerrarse, el foco vuelve a la pieza: con teclado o lector de pantalla no se pierde el lugar.
  useLayoutEffect(() => {
    const node = card.current;
    const from = document.activeElement;
    return () => {
      if (!node?.contains(document.activeElement) || !from?.isConnected) return;
      if (from instanceof HTMLElement || from instanceof SVGElement) {
        from.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div
      ref={card}
      role="group"
      aria-label={label}
      style={{
        left: spot?.left ?? 0,
        top: spot?.top ?? 0,
        visibility: spot ? "visible" : "hidden",
      }}
      className={`${className} glass bg-white/92! absolute z-20 max-h-[calc(100%-16px)] max-w-[calc(100%-16px)] overflow-y-auto rounded-xl`}
    >
      {children}
    </div>
  );
}
