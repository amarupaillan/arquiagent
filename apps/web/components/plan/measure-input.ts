export type MeasureUnit = "m" | "cm" | "mm";

export interface TypedMeasure {
  mm: number;
  /** Cómo se entendió: se muestra siempre, para que un error se vea antes de aceptar. */
  unit: MeasureUnit;
}

const FACTOR: Record<MeasureUnit, number> = { m: 1000, cm: 10, mm: 1 };

/**
 * Entiende una medida como la escribe la gente: "1,20" son metros y "120" son centímetros. Con unidad
 * escrita o elegida, manda la unidad. Los números que podrían ser las dos cosas ("3", "12,5") se
 * deciden por el valor que había: nadie cambia un muro de 3,50 m a 3 cm. null: no es una medida.
 */
export function readMeasure(
  text: string,
  options: { current?: number | null; unit?: MeasureUnit | null } = {},
): TypedMeasure | null {
  const found =
    /^(\d+(?:[.,]\d*)?|[.,]\d+)\s*(mts?|metros?|m|cms?|cent[ií]metros?|mms?|mil[ií]metros?)?\.?$/i.exec(
      text.trim(),
    );
  if (!found) return null;
  const written = (found[1] ?? "").replace(",", ".");
  const value = Number(written);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = unitOf(found[2]) ?? options.unit ?? guess(value, written.includes("."), options);
  return { mm: Math.round(value * FACTOR[unit] * 10) / 10, unit };
}

function unitOf(word: string | undefined): MeasureUnit | null {
  if (!word) return null;
  const text = word.toLowerCase();
  if (text.startsWith("c")) return "cm";
  return text.startsWith("mm") || text.startsWith("mil") ? "mm" : "m";
}

function guess(
  value: number,
  decimals: boolean,
  { current }: { current?: number | null },
): MeasureUnit {
  if (decimals && value < 10) return "m";
  if (!decimals && value >= 1000) return "mm";
  if (!decimals && value >= 30) return "cm";
  if (!current) return "cm";
  const off = (unit: MeasureUnit): number => Math.abs(Math.log((value * FACTOR[unit]) / current));
  return off("m") < off("cm") ? "m" : "cm";
}

/** Una tecla del teclado de medidas. `back` borra la última. */
export function press(text: string, key: string): string {
  if (key === "back") return text.slice(0, -1);
  if (key === ",") return text.includes(",") ? text : text === "" ? "0," : `${text},`;
  const next = text === "0" ? key : text + key;
  return next.replace(",", "").length > 5 ? text : next;
}

/**
 * Lo escrito en una casilla que dice "cm". "1,20" en una medida de 90 cm son metros y "5,5" en un muro de
 * 15 cm son centímetros: con decimales manda lo que quede más cerca de lo que había.
 */
export function readField(text: string, current: number | null): number | null {
  const plain = Number(text.trim().replace(",", "."));
  const near =
    current !== null && current > 0 && plain > 0 && plain < 10 && !/^\d+$/.test(text.trim());
  const off = (mm: number): number => Math.abs(Math.log(mm / (current ?? 1)));
  const unit = near ? (off(plain * 1000) < off(plain * 10) ? "m" : "cm") : null;
  return readMeasure(text, { current, unit })?.mm ?? null;
}
