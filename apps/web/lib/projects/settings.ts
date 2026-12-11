import { z } from "zod";

import type { Json } from "../database.types";

// Forma de project.settings (jsonb). W11 guarda aquí el fondo (background) y la calibración
// (calibration) del proyecto. Las demás claves (por ejemplo scale y tolerance_mm de la semilla)
// se conservan sin validar.

const pointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const backgroundSettingsSchema = z.object({
  type: z.enum(["image", "pdf"]),
  path: z.string().min(1).max(512),
  name: z.string().max(120),
  width: z.number().positive().max(20000),
  height: z.number().positive().max(20000),
  unit: z.enum(["px", "pt"]),
});

export const calibrationSettingsSchema = z.object({
  p1: pointSchema,
  p2: pointSchema,
  distanceMm: z.number().positive(),
  distanceUnits: z.number().positive(),
  mmPerUnit: z.number().positive(),
});

export const projectSettingsSchema = z
  .object({
    background: backgroundSettingsSchema.optional(),
    calibration: calibrationSettingsSchema.optional(),
  })
  .loose();

export type BackgroundSettings = z.infer<typeof backgroundSettingsSchema>;
export type CalibrationSettings = z.infer<typeof calibrationSettingsSchema>;
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;

/** Lee project.settings sin confiar en la forma. Si no encaja, devuelve vacío y no rompe la página. */
export function readProjectSettings(raw: unknown): ProjectSettings {
  const parsed = projectSettingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

/** Pasa la forma validada a jsonb. El objeto sale de readProjectSettings o de un esquema validado. */
export function toSettingsJson(settings: ProjectSettings): Json {
  return settings as unknown as Json;
}
