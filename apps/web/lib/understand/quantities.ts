/**
 * Números y medidas como se dicen en Chile, sin IA. Sirve para dos cosas: las órdenes que se
 * entienden solas (`quick.ts`) y comprobar que la IA no invente una medida (`check.ts`).
 *
 * Regla para un número sin unidad:
 * - menor que 10 con decimales: metros ("1,20"). Menor que 10 sin decimales: no se sabe.
 * - de 10 a 300: centímetros ("50", "12,5").
 * - más de 300: milímetros ("700").
 */
export type Unit = "m" | "cm" | "mm" | "deg";

export interface Quantity {
  kind: "quantity";
  value: number;
  unit: Unit | null;
  decimals: boolean;
  /** Hay más de una lectura razonable ("un metro cinco"): solo se usa después de preguntar. */
  doubtful: boolean;
}
export interface Word {
  kind: "word";
  text: string;
}
export type Token = Quantity | Word;

const FACTOR = { m: 1000, cm: 10, mm: 1 } as const;

/** Minúsculas y sin tildes. Conserva la eñe como n: solo se usa para comparar. */
export const plain = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const UNITS: Readonly<Record<string, Unit>> = {
  m: "m",
  mt: "m",
  mts: "m",
  metro: "m",
  metros: "m",
  cm: "cm",
  cms: "cm",
  centi: "cm",
  centis: "cm",
  centimetro: "cm",
  centimetros: "cm",
  mm: "mm",
  mili: "mm",
  milis: "mm",
  milimetro: "mm",
  milimetros: "mm",
  grado: "deg",
  grados: "deg",
  "°": "deg",
};

const SMALL: Readonly<Record<string, number>> = Object.fromEntries([
  ...(
    "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince " +
    "dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro " +
    "veinticinco veintiseis veintisiete veintiocho veintinueve"
  )
    .split(" ")
    .map((word, value) => [word, value] as const),
  ["un", 1],
  ["una", 1],
  ["veintiun", 21],
]);
const TENS: Readonly<Record<string, number>> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};
const HUNDREDS: Readonly<Record<string, number>> = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  trescientos: 300,
  cuatrocientos: 400,
  quinientos: 500,
  seiscientos: 600,
  setecientos: 700,
  ochocientos: 800,
  novecientos: 900,
};
const own = <T>(table: Readonly<Record<string, T>>, key: string | undefined): T | undefined =>
  key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;

interface Parsed {
  value: number;
  next: number;
}

/** De 0 a 99, en palabras. */
function belowHundred(words: readonly string[], at: number): Parsed | null {
  const small = own(SMALL, words[at]);
  if (small !== undefined) return { value: small, next: at + 1 };
  const ten = own(TENS, words[at]);
  if (ten === undefined) return null;
  const unit = words[at + 1] === "y" ? own(SMALL, words[at + 2]) : undefined;
  return unit !== undefined && unit >= 1 && unit <= 9
    ? { value: ten + unit, next: at + 3 }
    : { value: ten, next: at + 1 };
}

function belowThousand(words: readonly string[], at: number): Parsed | null {
  const hundred = own(HUNDREDS, words[at]);
  if (hundred === undefined) return belowHundred(words, at);
  const rest = words[at] === "cien" ? null : belowHundred(words, at + 1);
  return rest && rest.value > 0
    ? { value: hundred + rest.value, next: rest.next }
    : { value: hundred, next: at + 1 };
}

function spokenNumber(words: readonly string[], at: number): Parsed | null {
  const head = words[at] === "mil" ? { value: 1, next: at } : belowThousand(words, at);
  if (!head || words[head.next] !== "mil") return head;
  const rest = belowThousand(words, head.next + 1);
  return rest && rest.value > 0
    ? { value: head.value * 1000 + rest.value, next: rest.next }
    : { value: head.value * 1000, next: head.next + 1 };
}

interface Figure extends Parsed {
  decimals: boolean;
  /** "1.200": mil doscientos, o 1,2 si después dice metros. */
  grouped: boolean;
  spoken: boolean;
}

const GROUPED = /^[1-9]\d{0,2}(?:\.\d{3})+$/;
const FIGURE = /^\d+(?:[.,]\d+)?$/;

function figure(words: readonly string[], at: number): Figure | null {
  const word = words[at];
  if (word === undefined) return null;
  if (GROUPED.test(word)) {
    return {
      value: Number(word.replaceAll(".", "")),
      next: at + 1,
      decimals: false,
      grouped: true,
      spoken: false,
    };
  }
  let found: Figure | null = null;
  if (FIGURE.test(word)) {
    found = {
      value: Number(word.replace(",", ".")),
      next: at + 1,
      decimals: /[.,]/.test(word),
      grouped: false,
      spoken: false,
    };
  } else {
    const spoken = spokenNumber(words, at);
    if (spoken) found = { ...spoken, decimals: false, grouped: false, spoken: true };
  }
  if (!found || found.decimals) return found;
  // "uno coma cinco", "1 punto 20", "dos coma cero cinco"
  const mark = words[found.next];
  if (mark !== "coma" && mark !== "punto") return found;
  let next = found.next + 1;
  let zeros = "";
  while (words[next] === "cero") {
    zeros += "0";
    next += 1;
  }
  const digits = words[next] ?? "";
  const fraction = /^\d+$/.test(digits)
    ? { value: digits, next: next + 1 }
    : belowHundred(words, next);
  if (!fraction) return found;
  return {
    ...found,
    value: Number(`${found.value}.${zeros}${fraction.value}`),
    next: fraction.next,
    decimals: true,
  };
}

/** Lee la medida que empieza en `at`, con su unidad y sus "y medio". */
function quantityAt(
  words: readonly string[],
  at: number,
): { quantity: Quantity; next: number } | null {
  const make = (
    value: number,
    unit: Unit | null,
    next: number,
    more: { decimals?: boolean; doubtful?: boolean } = {},
  ) => ({
    quantity: {
      kind: "quantity" as const,
      value: Math.round(value * 1e6) / 1e6,
      unit,
      decimals: more.decimals ?? false,
      doubtful: more.doubtful ?? false,
    },
    next,
  });
  const half = (index: number): boolean =>
    words[index] === "y" && (words[index + 1] === "medio" || words[index + 1] === "media");

  if (words[at] === "medio" && own(UNITS, words[at + 1]) === "m") return make(0.5, "m", at + 2);
  if (words[at] === "metro" && half(at + 1)) return make(1.5, "m", at + 3);

  const first = figure(words, at);
  if (!first) return null;
  const unit = own(UNITS, words[first.next]);
  let { value } = first;
  const { decimals } = first;

  if (unit === undefined) {
    if (half(first.next)) return make(value + 0.5, null, first.next + 2, { doubtful: true });
    // "uno veinte", "dos cincuenta": metros y centímetros.
    if (first.spoken && Number.isInteger(value) && value >= 1 && value <= 9) {
      const cents = belowHundred(words, first.next);
      if (cents && cents.value >= 10) return make(value + cents.value / 100, "m", cents.next);
    }
    // "un poco", "una cuarta": es un artículo, no una medida.
    if (first.spoken && value === 1) return null;
    return make(value, null, first.next, { decimals });
  }

  const after = first.next + 1;
  // "1.200 m" es 1,2 metros; "1.200 cm" no se entiende.
  if (first.grouped && unit === "m") value /= 1000;
  const doubtful = first.grouped && unit !== "m" && unit !== "mm";
  if (half(after)) return make(value + 0.5, unit, after + 2, { decimals, doubtful });
  if (unit === "m" && Number.isInteger(value)) {
    const from = words[after] === "y" ? after + 1 : after;
    const cents = figure(words, from);
    if (cents && Number.isInteger(cents.value) && cents.value >= 1 && cents.value < 100) {
      const named = own(UNITS, words[cents.next]) === "cm";
      const total = value + cents.value / 100;
      if (named) return make(total, "m", cents.next + 1);
      // "un metro cinco": 1,05 o 1,50.
      if (own(UNITS, words[cents.next]) === undefined) {
        return make(total, "m", cents.next, { doubtful: cents.value < 10 });
      }
    }
  }
  return make(value, unit, after, { decimals, doubtful });
}

/** Separa la frase en palabras y medidas. Los signos quedan como palabras de un carácter. */
export function tokenize(said: string): Token[] {
  const words = plain(said).match(/\d+(?:[.,]\d+)*|[a-z]+|\S/g) ?? [];
  const tokens: Token[] = [];
  let at = 0;
  while (at < words.length) {
    const found = quantityAt(words, at);
    if (found) {
      tokens.push(found.quantity);
      at = found.next;
    } else {
      tokens.push({ kind: "word", text: words[at] as string });
      at += 1;
    }
  }
  return tokens;
}

/** Milímetros según la regla de arriba. null: la unidad no está clara. */
export function toMm(quantity: Quantity): number | null {
  const { value, unit } = quantity;
  if (quantity.doubtful || unit === "deg") return null;
  let factor: number;
  if (unit !== null) factor = FACTOR[unit];
  else if (value < 10) {
    if (!quantity.decimals) return null;
    factor = FACTOR.m;
  } else factor = value <= 300 ? FACTOR.cm : FACTOR.mm;
  return Math.round(value * factor * 10) / 10;
}

/** Todas las lecturas posibles en milímetros, para comprobar lo que respondió la IA. */
export function readingsMm(quantity: Quantity): number[] {
  const { value, unit, doubtful } = quantity;
  if (unit === "deg") return [];
  const round = (mm: number): number => Math.round(mm * 10) / 10;
  if (unit === null) return [value, value * 10, value * 1000].map(round);
  const exact = value * FACTOR[unit];
  if (!doubtful || unit !== "m") return [round(exact)];
  // "un metro cinco": 1,05 o 1,50.
  const whole = Math.trunc(value);
  return [round(exact), round((whole + (value - whole) * 10) * 1000)];
}
