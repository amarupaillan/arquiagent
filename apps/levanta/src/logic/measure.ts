/** From 5 cm to 60 m: outside it is a typing mistake. */
export const MIN_MM = 50;
export const MAX_MM = 60_000;

export type Typed =
  /** `guessed`: there was neither comma nor unit, so the app shows how it read it. */
  { mm: number; guessed: boolean } | { error: "empty" | "range" | "unreadable" };

const UNIT_MM = { mm: 1, cm: 10, m: 1000 } as const;

/**
 * «2,40», «2.40 m» and «240 cm» are the same. Without a unit: with a comma, metres; without one, up to
 * 19 are metres, up to 999 centimetres, and from there millimetres (Levanta's approved keypad).
 */
export function readMeasure(text: string): Typed {
  const clean = text.trim().toLowerCase();
  if (clean === "") return { error: "empty" };
  const [, whole, decimals, word] =
    /^(\d{1,6})(?:[.,](\d{0,3}))?\s*(mm|cm|mts?|m|metros?|cent[ií]metros?|mil[ií]metros?)?\.?$/.exec(
      clean,
    ) ?? [];
  if (whole === undefined) return { error: "unreadable" };
  const comma = decimals !== undefined;
  const value = Number(`${whole}.${decimals || "0"}`);
  const unit = word
    ? word.startsWith("cm") || word.startsWith("cen")
      ? "cm"
      : word === "mm" || word.startsWith("mil")
        ? "mm"
        : "m"
    : comma || value <= 19
      ? "m"
      : value <= 999
        ? "cm"
        : "mm";
  const mm = Math.round(value * UNIT_MM[unit]);
  if (mm < MIN_MM || mm > MAX_MM) return { error: "range" };
  return { mm, guessed: !comma && !word };
}

/** As the person would type it, in metres and with a comma: "5,02", "2,345". */
export const typedMetres = (mm: number): string =>
  (mm / 1000).toFixed(3).replace(".", ",").replace(/0$/, "");

/** One key of the keypad. It takes a single comma, three decimals and six digits. */
export function press(text: string, key: string): string {
  if (key === "borrar") return text.slice(0, -1);
  if (key === ",") return text.includes(",") ? text : `${text || "0"},`;
  const next = text + key;
  return /^\d{0,6}(,\d{0,3})?$/.test(next) ? next : text;
}
