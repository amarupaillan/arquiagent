import type { Doc } from "@arquiagent/plan-core";

import type { Pt } from "./geometry.ts";
import type { InkStroke, WallSegment } from "./preclassify.ts";

/** Margen alrededor de los trazos para considerar entidades "dentro del recorte" (mm). */
export const CONTEXT_MARGIN_MM = 1500;
export const CONTEXT_MAX_ENTITIES = 80;

export interface Bbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bboxOf(points: readonly Pt[]): Bbox {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    box.minX = Math.min(box.minX, p.x);
    box.minY = Math.min(box.minY, p.y);
    box.maxX = Math.max(box.maxX, p.x);
    box.maxY = Math.max(box.maxY, p.y);
  }
  return box;
}

const inside = (p: Pt, box: Bbox): boolean =>
  p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;

export interface InterpretContext {
  crop_mm: Bbox;
  scale_note: string;
  entities: Array<Record<string, unknown>>;
  selected_id: string | null;
  transcript: string | null;
  recent_intents: string[];
  catalog_names: string[];
  strokes: Array<{ id: string; kind: string; points: Pt[]; crosses_walls: string[] }>;
}

/**
 * Contexto que recibe el modelo (paso 3): entidades dentro del recorte, escala
 * y los últimos ejemplos aceptados. Compacto y con tope de entidades.
 */
export function buildEntities(doc: Doc, crop: Bbox): Array<Record<string, unknown>> {
  const expanded: Bbox = {
    minX: crop.minX - CONTEXT_MARGIN_MM,
    minY: crop.minY - CONTEXT_MARGIN_MM,
    maxX: crop.maxX + CONTEXT_MARGIN_MM,
    maxY: crop.maxY + CONTEXT_MARGIN_MM,
  };
  const out: Array<Record<string, unknown>> = [];
  for (const wall of Object.values(doc.walls)) {
    if (inside(wall.a, expanded) || inside(wall.b, expanded)) {
      out.push({
        id: wall.id,
        type: "wall",
        a: wall.a,
        b: wall.b,
        thickness: wall.thickness,
        kind: wall.kind,
      });
    }
  }
  for (const opening of Object.values(doc.openings)) {
    if (doc.walls[opening.wall_id] && out.some((e) => e.id === opening.wall_id)) {
      out.push({
        id: opening.id,
        type: "opening",
        wall_id: opening.wall_id,
        offset: opening.offset,
        width: opening.width,
        opening_type: opening.type,
      });
    }
  }
  for (const equipment of Object.values(doc.equipment)) {
    if (inside(equipment.position, expanded)) {
      out.push({
        id: equipment.id,
        type: "equipment",
        label: equipment.label,
        position: equipment.position,
        rotation: equipment.rotation,
      });
    }
  }
  for (const soffit of Object.values(doc.soffits)) {
    if (soffit.polygon.some((p) => inside(p, expanded))) {
      out.push({
        id: soffit.id,
        type: "soffit",
        drop: soffit.drop,
        vertices: soffit.polygon.length,
      });
    }
  }
  return out.slice(0, CONTEXT_MAX_ENTITIES);
}

export function wallSegments(doc: Doc): WallSegment[] {
  return Object.values(doc.walls)
    .filter((wall) => wall.kind !== "demolish")
    .map((wall) => ({ id: wall.id, a: wall.a, b: wall.b }));
}

export function cropOf(strokes: readonly InkStroke[]): Bbox {
  return bboxOf(strokes.flatMap((stroke) => stroke.points));
}
