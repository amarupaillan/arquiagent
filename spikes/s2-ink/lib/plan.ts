// Test plan for the spike. Plain geometry in mm, no CAD semantics.
// Stands in for a real plan: it only has to give the pen something to draw over.

export type Wall = { id: string; x1: number; y1: number; x2: number; y2: number; thickness: number };

export type Equipment = { id: string; label: string; x: number; y: number; w: number; d: number };

export type Dimension = { x1: number; x2: number; y: number; text: string };

export type Gap = { x: number; y: number; w: number; horizontal: boolean; label: string };

export const PLAN_BOUNDS = { minX: -400, minY: -800, maxX: 9400, maxY: 6400 };

export const PLAN_WALLS: readonly Wall[] = [
  { id: "m-norte", x1: 0, y1: 0, x2: 9000, y2: 0, thickness: 200 },
  { id: "m-sur", x1: 0, y1: 6000, x2: 9000, y2: 6000, thickness: 200 },
  { id: "m-oeste", x1: 0, y1: 0, x2: 0, y2: 6000, thickness: 200 },
  { id: "m-este", x1: 9000, y1: 0, x2: 9000, y2: 6000, thickness: 200 },
  { id: "m-interior", x1: 5200, y1: 0, x2: 5200, y2: 3600, thickness: 150 },
];

export const PLAN_GAPS: readonly Gap[] = [
  { x: 1200, y: 0, w: 900, horizontal: true, label: "Puerta" },
  { x: 7000, y: 6000, w: 1500, horizontal: true, label: "Pasillo" },
];

export const PLAN_EQUIPMENT: readonly Equipment[] = [
  { id: "eq-horno", label: "Horno combinado", x: 600, y: 2200, w: 900, d: 800 },
  { id: "eq-campana", label: "Campana", x: 2000, y: 200, w: 1800, d: 900 },
  { id: "eq-meson", label: "Mesón", x: 6000, y: 3800, w: 2400, d: 700 },
  { id: "eq-refrig", label: "Refrigerador", x: 8000, y: 200, w: 800, d: 800 },
];

export const PLAN_DIMENSIONS: readonly Dimension[] = [{ x1: 0, x2: 9000, y: -400, text: "9.000" }];
