// Single view transform shared by the SVG plan and the ink canvas.
// Plan coordinates are millimetres (AGENTS/CONTEXT: unidades internas en mm).
// Screen = plan * scale + translate. Both layers consume the same View, so
// alignment is structural, not measured after the fact.

export type View = { readonly scale: number; readonly tx: number; readonly ty: number };

export type Point = { readonly x: number; readonly y: number };

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 8;

export const IDENTITY_VIEW: View = { scale: 1, tx: 0, ty: 0 };

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

export function screenToPlan(view: View, sx: number, sy: number): Point {
  return { x: (sx - view.tx) / view.scale, y: (sy - view.ty) / view.scale };
}

export function planToScreen(view: View, px: number, py: number): Point {
  return { x: px * view.scale + view.tx, y: py * view.scale + view.ty };
}

export function panBy(view: View, dx: number, dy: number): View {
  return { scale: view.scale, tx: view.tx + dx, ty: view.ty + dy };
}

// Zoom keeping the screen point (cx, cy) fixed on the plan.
export function zoomAt(view: View, factor: number, cx: number, cy: number): View {
  const scale = clampScale(view.scale * factor);
  const ratio = scale / view.scale;
  return {
    scale,
    tx: cx - (cx - view.tx) * ratio,
    ty: cy - (cy - view.ty) * ratio,
  };
}

// Two-finger gesture: zoom around the previous midpoint, then follow the midpoint.
export function pinchUpdate(
  view: View,
  prev: { mid: Point; dist: number },
  next: { mid: Point; dist: number },
): View {
  if (prev.dist <= 0) return view;
  const zoomed = zoomAt(view, next.dist / prev.dist, prev.mid.x, prev.mid.y);
  return panBy(zoomed, next.mid.x - prev.mid.x, next.mid.y - prev.mid.y);
}

// Fit a plan rectangle inside a viewport with a margin (in CSS px).
export function fitView(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  margin: number,
): View {
  const bw = bounds.maxX - bounds.minX;
  const bh = bounds.maxY - bounds.minY;
  const availW = Math.max(1, viewportWidth - margin * 2);
  const availH = Math.max(1, viewportHeight - margin * 2);
  const scale = clampScale(Math.min(availW / bw, availH / bh));
  const tx = margin + (availW - bw * scale) / 2 - bounds.minX * scale;
  const ty = margin + (availH - bh * scale) / 2 - bounds.minY * scale;
  return { scale, tx, ty };
}

// SVG transform string for the plan group.
export function svgTransform(view: View): string {
  return `matrix(${view.scale} 0 0 ${view.scale} ${view.tx} ${view.ty})`;
}

// Canvas setTransform arguments (a, b, c, d, e, f) for a device-pixel-ratio backing store.
export function canvasMatrix(view: View, dpr: number): [number, number, number, number, number, number] {
  return [view.scale * dpr, 0, 0, view.scale * dpr, view.tx * dpr, view.ty * dpr];
}
