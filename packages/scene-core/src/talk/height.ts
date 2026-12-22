/**
 * Height said by a person, in millimetres: "2,10", "2.10 m", "210 cm", "dos metros diez", "dos diez",
 * "metro ochenta". `undefined` when it is not one, or could not be the height of a finish.
 */
export function heightIn(text: string): number | undefined {
  const plain = text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();
  const half = /\b(\d+)\s*(?:metros?|mts?|m)\s+y\s+medio\b/.exec(plain);
  if (half) return Number(half[1]) * 1000 + 500;
  const digits =
    /(\d+(?:[.,]\d+)?)\s*(mm|cm|centimetros|metros?|mts?|m)?\b(?:\s*(?:con\s+)?(\d{1,2})\b)?/.exec(
      plain,
    );
  const value = digits ? fromDigits(digits) : fromWords(plain);
  return value !== undefined && value >= 50 && value <= 10_000 ? Math.round(value) : undefined;
}

function fromDigits([, number = "", unit, rest]: RegExpExecArray): number {
  const n = Number(number.replace(",", "."));
  if (unit === "mm") return n;
  if (unit === "cm" || unit === "centimetros") return n * 10;
  if (unit !== undefined) return n * 1000 + centimetres(rest);
  // No unit: 2100 is millimetres, 210 centimetres and 2,1 metres.
  return n >= 1000 ? n : n >= 20 ? n * 10 : n * 1000 + centimetres(rest);
}

const centimetres = (text: string | undefined): number =>
  text === undefined ? 0 : Number(text) * 10;

const UNITS: Readonly<Record<string, number>> = {
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veinticinco: 25,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
  medio: 50,
  media: 50,
};
const HUNDREDS: Readonly<Record<string, number>> = { cien: 100, ciento: 100, doscientos: 200 };

/** "ochenta y cinco": the numbers that follow each other, added up. */
function tens(words: readonly string[]): number {
  const end = words.findIndex((w) => !Object.hasOwn(UNITS, w));
  return (end < 0 ? words : words.slice(0, end)).reduce((sum, w) => sum + (UNITS[w] ?? 0), 0);
}

function fromWords(text: string): number | undefined {
  const words = text.split(/[^a-z]+/).filter((w) => w !== "" && w !== "y" && w !== "con");
  // "Media altura" is a place, not a number.
  if (/\bmedia\s+altura\b/.test(text)) return undefined;
  const start = words.findIndex(
    (w) => w === "metro" || Object.hasOwn(UNITS, w) || Object.hasOwn(HUNDREDS, w),
  );
  if (start < 0) return undefined;
  const hundreds = HUNDREDS[words[start] ?? ""];
  if (hundreds !== undefined) return (hundreds + tens(words.slice(start + 1))) * 10;
  let rest = words.slice(start);
  let metres = 1;
  if (rest[0] !== "metro") {
    metres = UNITS[rest[0] ?? ""] ?? 0;
    rest = rest.slice(1);
  }
  const said = /^(metros?|centimetros)$/.exec(rest[0] ?? "");
  if (said) rest = rest.slice(1);
  if (said?.[0] === "centimetros") return metres * 10;
  const cents = tens(rest);
  if (metres > 9) return cents === 0 ? metres * 10 : undefined;
  return metres * 1000 + cents * 10;
}
