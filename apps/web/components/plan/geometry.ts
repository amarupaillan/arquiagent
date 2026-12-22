/** Geometría plana de la pantalla. Milímetros del plano, x a la derecha e y hacia abajo. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function boxOf(points: readonly Point[]): Box {
  return {
    x0: Math.min(...points.map((p) => p.x)),
    y0: Math.min(...points.map((p) => p.y)),
    x1: Math.max(...points.map((p) => p.x)),
    y1: Math.max(...points.map((p) => p.y)),
  };
}

export const centerOf = (points: readonly Point[]): Point => {
  const box = boxOf(points);
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
};

export function inside(p: Point, polygon: readonly Point[]): boolean {
  let result = false;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      result = !result;
    }
  });
  return result;
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const size = dx * dx + dy * dy;
  const t = size === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / size));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Distancia de un punto a una figura. 0: está dentro. */
export function distanceTo(p: Point, polygon: readonly Point[]): number {
  if (inside(p, polygon)) return 0;
  return Math.min(
    ...polygon.map((a, index) => toSegment(p, a, polygon[(index + 1) % polygon.length] as Point)),
  );
}

export function areaOf(polygon: readonly Point[]): number {
  let twice = 0;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as Point;
    twice += a.x * b.y - a.y * b.x;
  });
  return Math.abs(twice) / 2;
}
