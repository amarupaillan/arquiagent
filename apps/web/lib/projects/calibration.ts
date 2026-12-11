// Calibración de escala del fondo: dos puntos sobre el fondo + distancia real en mm.
// Unidades del fondo: píxeles (imagen) o puntos PDF (PDF). Unidades internas: milímetros (CONTEXT.md).

export type Point = { x: number; y: number };

export type CalibrationInput = {
  p1: Point;
  p2: Point;
  distanceMm: number;
};

export type Calibration = {
  p1: Point;
  p2: Point;
  distanceMm: number;
  /** Distancia en unidades del fondo entre p1 y p2. */
  distanceUnits: number;
  /** Milímetros reales por unidad del fondo. */
  mmPerUnit: number;
};

export type CalibrationResult = { ok: true; value: Calibration } | { ok: false; error: string };

/** Puntos más cerca que esto (en unidades del fondo) no fijan una escala confiable. */
export const MIN_POINT_DISTANCE_UNITS = 1;
/** 1 km: cualquier cota mayor es un error de digitación en un plano de cocina. */
export const MAX_DISTANCE_MM = 1_000_000;

export function calibrationFromPoints(input: CalibrationInput): CalibrationResult {
  const { p1, p2, distanceMm } = input;

  const coordinates = [p1.x, p1.y, p2.x, p2.y];
  if (!coordinates.every((value) => Number.isFinite(value))) {
    return { ok: false, error: "Las coordenadas del punto no son válidas." };
  }

  if (!Number.isFinite(distanceMm) || distanceMm <= 0 || distanceMm > MAX_DISTANCE_MM) {
    return {
      ok: false,
      error: "La distancia real debe ser mayor que 0 mm y no superar 1.000.000 mm.",
    };
  }

  const distanceUnits = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (distanceUnits < MIN_POINT_DISTANCE_UNITS) {
    return { ok: false, error: "Los dos puntos están demasiado cerca. Márquelos más separados." };
  }

  return {
    ok: true,
    value: {
      p1: { x: p1.x, y: p1.y },
      p2: { x: p2.x, y: p2.y },
      distanceMm,
      distanceUnits,
      mmPerUnit: distanceMm / distanceUnits,
    },
  };
}
