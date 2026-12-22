import type { Drawing } from "@arquiagent/plan-core";

import type { Box, Point } from "./geometry";

/** Margen del plano dentro de su marco: la clase `p-3`. */
export const FRAME_PAD_PX = 12;

/** Del plano (mm) al marco visible (px): escala y dónde queda el cero. */
export interface Matrix {
  scale: number;
  x: number;
  y: number;
}

interface Pane {
  size: { width: number; height: number };
  zoom: number;
  scroll: { left: number; top: number };
}

/** Lo mismo que hace el navegador con un `viewBox` centrado, para poder ubicar cosas encima. */
export function matrixOf(view: Drawing["bounds"], pane: Pane): Matrix {
  const width = pane.size.width * pane.zoom - 2 * FRAME_PAD_PX;
  const height = pane.size.height * pane.zoom - 2 * FRAME_PAD_PX;
  const [w, h] = [view.max_x - view.min_x, view.max_y - view.min_y];
  const scale = Math.max(1e-6, Math.min(width / w, height / h));
  return {
    scale,
    x: FRAME_PAD_PX + (width - w * scale) / 2 - view.min_x * scale - pane.scroll.left,
    y: FRAME_PAD_PX + (height - h * scale) / 2 - view.min_y * scale - pane.scroll.top,
  };
}

export const toPlan = (m: Matrix, p: Point): Point => ({
  x: (p.x - m.x) / m.scale,
  y: (p.y - m.y) / m.scale,
});

export const boxToScreen = (m: Matrix, box: Box): Box => ({
  x0: box.x0 * m.scale + m.x,
  y0: box.y0 * m.scale + m.y,
  x1: box.x1 * m.scale + m.x,
  y1: box.y1 * m.scale + m.y,
});

/** Agranda una figura `by` mm hacia afuera, para rodearla sin taparla. */
export function outset(polygon: readonly Point[], by: number): Point[] {
  let twice = 0;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as Point;
    twice += a.x * b.y - a.y * b.x;
  });
  const side = twice >= 0 ? 1 : -1;
  const normal = (a: Point, b: Point): Point => {
    const size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (side * (b.y - a.y)) / size, y: (-side * (b.x - a.x)) / size };
  };
  return polygon.map((p, index) => {
    const n = normal(polygon[(index - 1 + polygon.length) % polygon.length] as Point, p);
    const m = normal(p, polygon[(index + 1) % polygon.length] as Point);
    // En una punta muy aguda el cruce se va lejos: se corta.
    const k = Math.min(3, 1 / Math.max(0.05, 1 + n.x * m.x + n.y * m.y));
    return { x: p.x + (n.x + m.x) * k * by, y: p.y + (n.y + m.y) * k * by };
  });
}
