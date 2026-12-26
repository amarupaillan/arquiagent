/** La misma regla del lector de DXF (`cad_worker/section_read.py`) para una cota escrita. */
const WRITTEN = /^\s*(?:h\s*=\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*$/i;
const FACTOR = { mm: 1, cm: 10, m: 1000 } as const;
/** Las alturas de cielo que acepta el plano (`LIMITS.ceilingHeightMm`). */
const [LOW, HIGH] = [1500, 15_000];

/** null: no se entiende, o no puede ser una altura de cielo. Sin unidad, solo si cabe de una forma. */
export function cotaMm(written: string): number | null {
  const [, number, unit] = WRITTEN.exec(written) ?? [];
  if (number === undefined) return null;
  const value = Number(number.replace(",", "."));
  const factors = unit ? [FACTOR[unit.toLowerCase() as keyof typeof FACTOR]] : [1, 10, 1000];
  const fits = factors.map((f) => Math.round(value * f)).filter((mm) => mm >= LOW && mm <= HIGH);
  return fits.length === 1 ? (fits[0] as number) : null;
}
