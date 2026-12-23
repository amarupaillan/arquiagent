import type { ServicePoint, State } from "@arquiagent/ops-schema";

import type { Doc } from "../doc.ts";
import { add, leftNormal, type Point, scale, sub, unit } from "../geometry.ts";

/** Dónde queda un punto visto desde arriba. */
export interface ServicePlace {
  at: Point;
  /** Punta de la canaleta. */
  to?: Point;
  /** Hacia dónde mira, si sale de un muro. */
  normal?: Point;
}

/** `undefined`: apunta a un muro que no existe. */
export function servicePlace(doc: Doc, point: ServicePoint): ServicePlace | undefined {
  const { host, run } = point;
  if (host.on !== "wall") {
    return { at: { ...host.at }, ...(run ? { to: { ...run.to } } : {}) };
  }
  const wall = Object.hasOwn(doc.walls, host.wall_id) ? doc.walls[host.wall_id] : undefined;
  if (wall === undefined) return undefined;
  const dir = unit(sub(wall.b, wall.a));
  const normal = scale(leftNormal(dir), host.side === "left" ? 1 : -1);
  const at = add(add(wall.a, scale(dir, host.offset)), scale(normal, wall.thickness / 2));
  return { at, normal };
}

/** Un punto se va con su muro: si el muro se demuele, el punto también. */
export function serviceState(doc: Doc, { host, state = "new" }: ServicePoint): State {
  const wall = host.on === "wall" ? doc.walls[host.wall_id] : undefined;
  return wall?.kind === "demolish" ? "demolish" : state;
}

/** Rectángulo de una canaleta, de punta a punta. */
export function runPolygon(from: Point, to: Point, width: number): Point[] {
  const half = scale(leftNormal(unit(sub(to, from))), width / 2);
  return [add(from, half), add(to, half), sub(to, half), sub(from, half)];
}
