import { type Quantity, toMm, tokenize } from "../understand/quantities.ts";
import { type Dimension, typicalSize } from "../understand/sizes.ts";
import type { Dims } from "./types.ts";

/** Las medidas de "un mesón de 1,50 por 70 en el muro de abajo", y la frase sin ellas. */
export interface SaidMeasures {
  /** Minúsculas y sin signos, como `plain`. */
  text: string;
  dims: Partial<Dims>;
  /** "4 platos", "2 tazas". */
  counts: string[];
  /** Lo último que dijo fue una medida. */
  last: boolean;
}

const KEYS: Readonly<Record<string, readonly [keyof Dims, Dimension]>> = {
  ancho: ["w", "width"],
  largo: ["w", "width"],
  frente: ["w", "width"],
  fondo: ["d", "depth"],
  profundidad: ["d", "depth"],
  profundo: ["d", "depth"],
  alto: ["h", "height"],
  altura: ["h", "height"],
};
const IN_ORDER = [KEYS.ancho, KEYS.fondo, KEYS.alto];

const LEAD = "(?:(?:que mida|de|con|y) )?";
const TOGETHER = new RegExp(`${LEAD}#(\\d+) (?:por|x) #(\\d+)(?: (?:por|x) #(\\d+))?`, "g");
const NAMED = new RegExp(`${LEAD}#(\\d+) (?:de )?(${Object.keys(KEYS).join("|")})\\b`, "g");
const COUNT =
  /(?:(?:de|con|y) )?#(\d+) (platos?|quemadores|quemador|hornallas?|fuegos?|tazas?|pozas?|cubetas?|canastillos?|canastos?|puertas?)\b/g;
const ALONE = /(?:que mida|de) #(\d+)(?= |$)/g;

/** null: no hay medidas, o hay un número que no se sabe qué es. */
export function readSize(said: string): SaidMeasures | null {
  const quantities: Quantity[] = [];
  const words = tokenize(said).flatMap((token) => {
    if (token.kind === "quantity") return [`#${quantities.push(token) - 1}`];
    return /^[a-z]+$/.test(token.text) ? [token.text] : [];
  });
  if (quantities.length === 0) return null;

  const dims: Partial<Dims> = {};
  const counts: string[] = [];
  let clear = true;
  const take = (at: string | undefined, to: readonly [keyof Dims, Dimension] | undefined): void => {
    const quantity = quantities[Number(at)];
    const mm = quantity && to ? toMm(quantity, { typical: typicalSize("equipment", to[1]) }) : null;
    if (mm === null || !to || dims[to[0]] !== undefined) clear = false;
    else dims[to[0]] = mm;
  };
  const before = words.join(" ");
  const text = before
    .replace(COUNT, (whole, at: string, noun: string) => {
      const { value, unit } = quantities[Number(at)] ?? {};
      if (value === undefined || unit !== null || !Number.isInteger(value)) return whole;
      counts.push(`${value} ${noun}`);
      return "";
    })
    .replace(TOGETHER, (_, ...found: Array<string | undefined>) => {
      found.slice(0, 3).forEach((at, index) => at !== undefined && take(at, IN_ORDER[index]));
      return "";
    })
    .replace(NAMED, (_, at: string, name: string) => {
      take(at, KEYS[name]);
      return "";
    })
    .replace(ALONE, (_, at: string) => {
      take(at, KEYS.ancho);
      return "";
    })
    .replace(/ +/g, " ")
    .trim();
  if (!clear || text.includes("#")) return null;
  return { text, dims, counts, last: /#\d+(?: (?:de )?[a-z]+)?$/.test(before) };
}
