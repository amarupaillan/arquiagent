import { type TextKey, TEXTS } from "../texts.ts";

/** What fills the gaps. Numbers arrive already written: see `metres` and `centimetres`. */
export type Gaps = Readonly<Record<string, string | number>>;

/** "5,02": metres with a comma and two decimals. */
export const metres = (mm: number): string => (mm / 1000).toFixed(2).replace(".", ",");

/** Whole centimetres, rounded up and never 0: an error is not hidden by rounding. */
export const centimetres = (mm: number): number => Math.max(1, Math.ceil(mm / 10 - 1e-9));

const ONE: readonly (readonly [RegExp, string])[] = [
  [/\blas 1 que llevas están guardadas/i, "la que llevas está guardada"],
  [/\b1 fotos guardadas/, "1 foto guardada"],
  [/\b1 fotos/, "1 foto"],
  [/\bLas 1 quedan guardadas/, "La foto queda guardada"],
  [/\bFaltan unas 1\b/, "Falta 1"],
];

export function fill(template: string, gaps: Gaps = {}): string {
  const filled = template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = gaps[name];
    if (value === undefined) throw new Error(`the gap ${name} is empty: ${template}`);
    return String(value);
  });
  return ONE.reduce((text, [many, one]) => text.replace(many, one), filled)
    .replace(/(^|[.?!:] )(\p{Ll})/gu, (all, before: string, letter: string) =>
      before.startsWith(":") ? all : before + letter.toUpperCase(),
    )
    .trim();
}

export const phrase = (key: TextKey, gaps?: Gaps): string => fill(TEXTS[key], gaps);

/** On screen, "≈" and the unit never leave their number at the end of a line. */
export const glued = (text: string): string =>
  text.replace(/≈ /g, "≈\u00a0").replace(/(\d) (cm|m)\b/g, "$1\u00a0$2");

const UNITS =
  "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(
    " ",
  );
const TENS = "treinta cuarenta cincuenta sesenta setenta ochenta noventa".split(" ");

function inWords(n: number): string {
  if (n < 30) return UNITS[n] as string;
  const tens = TENS[Math.floor(n / 10) - 3] as string;
  return n % 10 === 0 ? tens : `${tens} y ${UNITS[n % 10]}`;
}

/** The same phrase for the phone's voice: "5,02 m" is said "cinco coma cero dos metros". */
export function spoken(text: string): string {
  return text
    .replace(/(\d+) ?m(?![\p{L}\d])/gu, "$1 metros")
    .replace(/(\d+) ?cm(?![\p{L}\d])/gu, "$1 centímetros")
    .replace(/≈ ?/g, "unos ")
    .replace(/\b(\d{1,2}),(\d)(\d)?\b/g, (_, whole: string, first: string, second = "") => {
      const decimals =
        first === "0"
          ? `cero${second && ` ${UNITS[Number(second)]}`}`
          : inWords(Number(first + second));
      return `${inWords(Number(whole))} coma ${decimals}`;
    });
}
