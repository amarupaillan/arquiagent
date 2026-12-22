import { type LengthUnit, plain } from "./quantities.ts";

/** Lo único aprendido que puede cambiar una medida: en qué unidad habla cuando no la dice. */
export const unitLesson = (unit: keyof typeof UNITS): string =>
  `Cuando dice un número sin unidad, son ${unit}.`;

const UNITS = { milímetros: "mm", centímetros: "cm", metros: "m" } as const;
const LESSONS = new Map<string, LengthUnit>(
  Object.entries(UNITS).map(([word, unit]) => [
    plain(unitLesson(word as keyof typeof UNITS)),
    unit,
  ]),
);

/** Un número o un lado dentro de otra lección ("el pasillo mide un metro") no dice nada de esto. */
export function taughtUnit(lessons: readonly string[]): LengthUnit | null {
  for (const lesson of lessons.toReversed()) {
    const unit = LESSONS.get(plain(lesson).trim());
    if (unit) return unit;
  }
  return null;
}
