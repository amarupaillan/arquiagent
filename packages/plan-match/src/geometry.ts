export interface Point {
  readonly x: number;
  readonly y: number;
}

export const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
export const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
export const scale = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Point, q: Point): number => p.x * q.x + p.y * q.y;
export const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
export const dist = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);
export const mid = (p: Point, q: Point): Point => scale(add(p, q), 0.5);
export const unit = (p: Point): Point => scale(p, 1 / (Math.hypot(p.x, p.y) || 1));

export const spin = (p: Point, angle: number): Point => {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
};

/** Between -180 and 180. */
export const turnOf = (degrees: number): number => {
  const rest = ((degrees % 360) + 360) % 360;
  return rest > 180 ? rest - 360 : rest;
};

/** Where to put the survey over the plan: first it turns around the origin, then it slides. */
export interface Pose {
  /** Radians. In the plan y goes down, so a positive angle turns clockwise on the screen. */
  readonly angle: number;
  readonly shift: Point;
}

export const place = (p: Point, { angle, shift }: Pose): Point => add(spin(p, angle), shift);
