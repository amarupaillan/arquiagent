import type { Op } from "@arquiagent/ops-schema";

import { dist, type Pt } from "./geometry.ts";
import type { StrokeShape } from "./preclassify.ts";

/** Tolerancias del ajuste (mm y grados). Valores de PLAN.md A5. */
export const SNAP_POINT_TOLERANCE_MM = 20;
export const SNAP_ANGLE_TOLERANCE_DEG = 5;
export const ROUND_MM = 10;
const ANCHOR_MAX_DISTANCE_MM = 1500;

export const roundMm = (value: number): number => Math.round(value / ROUND_MM) * ROUND_MM;
const roundPt = (p: Pt): Pt => ({ x: roundMm(p.x), y: roundMm(p.y) });

/** Ángulo en grados de un segmento a→b, en [0, 360). */
const angleOf = (a: Pt, b: Pt): number => {
  const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return (deg + 360) % 360;
};

/**
 * Extremo de un segmento a→b alineado a a. Si el ángulo está a 5° o menos de un
 * múltiplo de 45° (0, 45, 90, ...), el extremo queda exactamente en ese ángulo y la
 * longitud se redondea a 10 mm. El redondeo de coordenadas NO se aplica después,
 * así el ángulo no se pierde. Si no hay alineación, el extremo solo se redondea.
 */
export function alignSegment(a: Pt, b: Pt): Pt {
  const raw = dist(a, b);
  if (raw === 0) return { ...a };
  const current = angleOf(a, b);
  const nearest = Math.round(current / 45) * 45;
  if (Math.abs(current - nearest) > SNAP_ANGLE_TOLERANCE_DEG) return roundPt(b);
  const length = roundMm(raw);
  const rad = (nearest * Math.PI) / 180;
  return { x: a.x + length * Math.cos(rad), y: a.y + length * Math.sin(rad) };
}

/** Si `p` está a menos de 20 mm de un ancla existente, devuelve el ancla (el punto exacto del plano). */
export function snapToAnchors(p: Pt, anchors: readonly Pt[]): Pt {
  let best: Pt | null = null;
  let bestDistance = SNAP_POINT_TOLERANCE_MM;
  for (const anchor of anchors) {
    const d = dist(p, anchor);
    if (d <= bestDistance) {
      best = anchor;
      bestDistance = d;
    }
  }
  return best ? { ...best } : p;
}

/**
 * Rotación de equipo en grados (ops-schema: Rotation es grados, no mm). Si está a 5° o
 * menos de un múltiplo de 45°, se fuerza a ese múltiplo; si no, se conserva tal cual.
 */
export const snapRotation = (deg: number): number => {
  const nearest = Math.round(deg / 45) * 45;
  return Math.abs(deg - nearest) <= SNAP_ANGLE_TOLERANCE_DEG ? nearest : deg;
};

/**
 * Ajusta los números de cada operación: puntos a anclas existentes, ángulos 0/45/90
 * (y múltiplos de 45°) y medidas redondeadas a 10 mm. No cambia la intención de la
 * operación; solo su precisión. Devuelve nuevas operaciones (no muta la entrada).
 */
export function adjustOps(ops: readonly Op[], anchors: readonly Pt[]): Op[] {
  return ops.map((op): Op => {
    switch (op.op) {
      case "wall.add": {
        const a = snapToAnchors(roundPt(op.a), anchors);
        const anchoredB = snapToAnchors(op.b, anchors);
        const sameAsRaw = anchoredB.x === op.b.x && anchoredB.y === op.b.y;
        const b = sameAsRaw ? alignSegment(a, op.b) : anchoredB;
        return { ...op, a, b, thickness: roundMm(op.thickness) };
      }
      case "wall.set":
        return { ...op, patch: roundFields(op.patch, ["thickness", "height"]) };
      case "wall.move":
        return { ...op, delta: roundPt(op.delta) };
      case "opening.add":
        return { ...op, offset: roundMm(op.offset), width: roundMm(op.width) };
      case "opening.set":
        return { ...op, patch: roundFields(op.patch, ["offset", "width", "sill", "head"]) };
      case "soffit.add":
        return {
          ...op,
          polygon: op.polygon.map(roundPt),
          drop: roundMm(op.drop),
          depth: roundMm(op.depth ?? 0) || undefined,
        };
      case "equipment.place":
        return {
          ...op,
          position: roundPt(op.position),
          rotation: snapRotation(op.rotation),
          footprint: op.footprint
            ? { w: roundMm(op.footprint.w), d: roundMm(op.footprint.d) }
            : undefined,
        };
      case "equipment.move":
        return {
          ...op,
          position: roundPt(op.position),
          rotation: op.rotation === undefined ? undefined : snapRotation(op.rotation),
        };
      case "dim.add":
        return {
          ...op,
          offset: op.offset === undefined ? undefined : roundMm(op.offset),
          value_override: op.value_override === undefined ? undefined : roundMm(op.value_override),
        };
      case "dim.set":
        return { ...op, value: roundMm(op.value) };
      case "note.add":
        return { ...op, position: roundPt(op.position) };
      default:
        return op;
    }
  });
}

/** Redondea a 10 mm solo los campos numéricos indicados que estén presentes. */
function roundFields<T extends object>(patch: T, fields: ReadonlyArray<keyof T>): T {
  const out: Record<string, unknown> = { ...(patch as Record<string, unknown>) };
  for (const field of fields) {
    const value = out[field as string];
    if (typeof value === "number") out[field as string] = roundMm(value);
  }
  return out as T;
}

/**
 * Las `wall.add` toman sus extremos de los trazos rectos del arquitecto. Cada
 * `wall.add` se empareja con el trazo recto no usado más cercano (por punto medio,
 * hasta 1.500 mm), y sus extremos pasan a ser los extremos del trazo. El modelo
 * decide QUÉ muro; el código decide DÓNDE.
 */
export function anchorWallsToStrokes(ops: readonly Op[], shapes: readonly StrokeShape[]): Op[] {
  const free = shapes.filter((shape) => shape.kind === "line" && shape.simplified.length >= 2);
  const used = new Set<string>();
  return ops.map((op) => {
    if (op.op !== "wall.add") return op;
    const mid = { x: (op.a.x + op.b.x) / 2, y: (op.a.y + op.b.y) / 2 };
    let best: StrokeShape | null = null;
    let bestDistance = ANCHOR_MAX_DISTANCE_MM;
    for (const shape of free) {
      if (used.has(shape.strokeId)) continue;
      const first = shape.simplified[0]!;
      const last = shape.simplified[shape.simplified.length - 1]!;
      const strokeMid = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
      const d = dist(mid, strokeMid);
      if (d <= bestDistance) {
        best = shape;
        bestDistance = d;
      }
    }
    if (!best) return op;
    used.add(best.strokeId);
    const first = best.simplified[0]!;
    const last = best.simplified[best.simplified.length - 1]!;
    // El extremo `a` queda con el más cercano al `a` del modelo.
    const keepOrder = dist(op.a, first) <= dist(op.a, last);
    return { ...op, a: keepOrder ? first : last, b: keepOrder ? last : first };
  });
}
