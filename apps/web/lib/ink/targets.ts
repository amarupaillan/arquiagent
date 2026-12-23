import { sweeps } from "@arquiagent/plan-core";

import type { PlanDoc } from "./contract";
import {
  add,
  areaCenter,
  bandPolygon,
  boxPolygon,
  centroid,
  dist,
  dot,
  type Pt,
  scale,
  sharedArea,
  polygonArea,
  signedDistance,
  sub,
  unit,
} from "./geometry";
import { grade } from "./shapes";

/** Lo que hace falta del plano para leer una marca. Sirve también el documento de la versión 1. */
export type InkDoc = Pick<PlanDoc, "walls" | "openings" | "equipment" | "soffits"> &
  Partial<Pick<PlanDoc, "elements">>;

export type TargetKind = "equipment" | "element" | "wall" | "opening" | "soffit";

export interface InkTarget {
  id: string;
  kind: TargetKind;
  /** Cómo se le dice a la persona. */
  name: string;
  /** Figuras convexas, en px (mm × zoom). La primera es la principal. */
  shapes: Pt[][];
  /** El mismo de `pieceCenter` en plan-core: desde ahí se mide una flecha. */
  center: Pt;
  state?: "existing" | "new" | "demolish";
  wall?: InkWall;
  /** Muro donde va un vano. */
  host?: InkWall;
}

export interface InkWall {
  id: string;
  a: Pt;
  b: Pt;
  u: Pt;
  length: number;
  thickness: number;
  state: "existing" | "new" | "demolish";
  band: Pt[];
}

export interface Scene {
  targets: InkTarget[];
  walls: InkWall[];
  pxPerMm: number;
}

const OPENING_NAMES = { door: "puerta", window: "ventana", pass: "paso" } as const;
const ELEMENT_NAMES = {
  column: "pilar",
  beam: "viga",
  duct: "ducto",
  counter: "mesón de obra",
  plinth: "zócalo",
} as const;

export function sceneOf(doc: InkDoc, pxPerMm: number): Scene {
  const px = (p: Pt): Pt => scale(p, pxPerMm);
  const walls = Object.values(doc.walls).map((wall): InkWall => {
    const a = px(wall.a);
    const b = px(wall.b);
    const thickness = wall.thickness * pxPerMm;
    return {
      id: wall.id,
      a,
      b,
      u: unit(sub(b, a)),
      length: dist(a, b),
      thickness,
      state: wall.kind,
      band: bandPolygon(a, b, thickness),
    };
  });
  const targets: InkTarget[] = [];
  for (const item of Object.values(doc.equipment)) {
    const center = px(item.position);
    targets.push({
      id: item.id,
      kind: "equipment",
      name: item.label,
      center,
      shapes: [
        boxPolygon(center, item.footprint.w * pxPerMm, item.footprint.d * pxPerMm, item.rotation),
      ],
      ...(item.state ? { state: item.state } : {}),
    });
  }
  for (const item of Object.values(doc.elements ?? {})) {
    const [w, d] =
      item.section.kind === "rect"
        ? [item.section.w, item.section.d]
        : [item.section.diameter, item.section.diameter];
    const path = item.path.map(px);
    const first = path[0];
    if (!first) continue;
    const shapes =
      path.length === 1
        ? [boxPolygon(first, w * pxPerMm, d * pxPerMm, 0)]
        : path.slice(1).map((p, i) => bandPolygon(path[i] as Pt, p, w * pxPerMm));
    targets.push({
      id: item.id,
      kind: "element",
      name: item.label ?? ELEMENT_NAMES[item.type],
      center: centroid(path),
      shapes,
      ...(item.state ? { state: item.state } : {}),
    });
  }
  for (const wall of walls) {
    targets.push({
      id: wall.id,
      kind: "wall",
      name: "muro",
      shapes: [wall.band],
      center: scale(add(wall.a, wall.b), 0.5),
      state: wall.state,
      wall,
    });
  }
  for (const opening of Object.values(doc.openings)) {
    const host = walls.find((wall) => wall.id === opening.wall_id);
    if (!host) continue;
    const from = add(host.a, scale(host.u, opening.offset * pxPerMm));
    const width = opening.width * pxPerMm;
    const to = add(from, scale(host.u, width));
    const shapes = [bandPolygon(from, to, host.thickness)];
    if (opening.type === "door" && sweeps(opening)) {
      // La hoja abierta también es la puerta: es donde la gente la marca.
      const n = scale({ x: -host.u.y, y: host.u.x }, opening.swing === "right" ? -1 : 1);
      const leaf = opening.swing === "double" ? width / 2 : width;
      const middle = add(scale(add(from, to), 0.5), scale(n, leaf / 2));
      const half = scale(host.u, width / 2);
      shapes.push(bandPolygon(sub(middle, half), add(middle, half), leaf));
    }
    targets.push({
      id: opening.id,
      kind: "opening",
      name: OPENING_NAMES[opening.type],
      shapes,
      center: scale(add(from, to), 0.5),
      host,
    });
  }
  for (const soffit of Object.values(doc.soffits)) {
    const polygon = soffit.polygon.map(px);
    targets.push({
      id: soffit.id,
      kind: "soffit",
      name: "cenefa",
      shapes: [polygon],
      center: areaCenter(polygon),
    });
  }
  return { targets, walls, pxPerMm };
}

export const distanceTo = (p: Pt, target: InkTarget): number =>
  Math.min(...target.shapes.map((shape) => signedDistance(p, shape)));

/** Parte de la pieza que queda dentro de `region` (convexa), de 0 a 1. */
export function covered(target: InkTarget, region: readonly Pt[]): number {
  const main = target.shapes[0] ?? [];
  return sharedArea(main, region) / Math.max(1e-6, Math.abs(polygonArea(main)));
}

export interface Scored {
  target: InkTarget;
  score: number;
}

/** Ventaja mínima sobre la segunda opción para no tener que preguntar. */
export const CLEAR_LEAD = 0.3;

/**
 * Sobre qué está una marca (una cruz o un tachado) con centro `center` y contorno `hull`. Devuelve
 * de más a menos probable. Cuenta dónde cae el centro y si el tamaño calza con lo que marca.
 */
export function underMark(scene: Scene, center: Pt, hull: readonly Pt[]): Scored[] {
  const area = Math.max(1, Math.abs(polygonArea(hull)));
  const scored = scene.targets.map((target): Scored => {
    const main = target.shapes[0] ?? [];
    const thin = Math.max(2, -signedDistance(target.center, main));
    const centered = grade(distanceTo(center, target), 11, -Math.min(5, thin * 0.6));
    if (centered === 0) return { target, score: 0 };
    const within = Math.max(...target.shapes.map((shape) => sharedArea(hull, shape))) / area;
    let fit = Math.max(within, covered(target, hull));
    if (target.wall) fit = Math.max(within, acrossWall(target.wall, center, hull));
    if (target.host) fit = Math.max(fit, acrossWall(target.host, center, hull));
    return { target, score: centered * grade(fit, 0.2, 0.7) };
  });
  // Un vano está hecho en el muro: si la marca es de su porte, no es por el muro entero.
  for (const item of scored) {
    const host = item.target.host;
    if (!host || item.score < 0.4) continue;
    const reach = hull.map((p) => dot(sub(p, host.a), host.u));
    const gap = (item.target.shapes[0] ?? []).map((p) => dot(sub(p, host.a), host.u));
    const wide =
      (Math.max(...reach) - Math.min(...reach)) / Math.max(1, Math.max(...gap) - Math.min(...gap));
    const wall = scored.find((other) => other.target.wall === host);
    if (wall) wall.score *= grade(wide, 1.35, 1.8);
  }
  // La cenefa va en el cielo y tapa lo de abajo: solo cuenta si ahí no hay otra cosa.
  if (scored.some((item) => item.target.kind !== "soffit" && item.score > 0.25)) {
    for (const item of scored) if (item.target.kind === "soffit") item.score = 0;
  }
  return scored.filter((item) => item.score > 0.05).sort((p, q) => q.score - p.score);
}

/** De 0 a 1: cuánto sobresale la marca por las dos caras del muro. */
function acrossWall(wall: InkWall, center: Pt, hull: readonly Pt[]): number {
  const n = { x: -wall.u.y, y: wall.u.x };
  const across = hull.map((p) => dot(sub(p, wall.a), n));
  const half = Math.max(1, wall.thickness / 2);
  return Math.min(1, Math.max(...across) / half, -Math.min(...across) / half) * 0.75;
}
