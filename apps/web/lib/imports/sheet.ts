import { classifyEquipment } from "@arquiagent/plan-core";

import { countsOf, kindOfProduct } from "../library/component.ts";
import { plain } from "../library/kinds.ts";
import { codesOf as modelCodes } from "../library/model-code.ts";
import type { Product } from "../library/types.ts";
import { type CodeList, codesOf, rowFor, type SheetDetail } from "./code-names.ts";
import type { ImportPiece, LooseText } from "./contract.ts";

/**
 * La ficha de equipos del plano: qué es cada número, con qué producto de la librería calza y si sus
 * cantidades cuadran con lo dibujado. Todo se compara con código; lo que no es seguro se propone.
 */

/** Una fila de la ficha. */
export interface SheetRow extends SheetDetail {
  name: string;
}

export type RowMatch =
  /** Es ese producto: misma marca y modelo, o su mismo código. */
  | { state: "matched"; by: "model" | "code"; product: Product }
  /** Se le parece. No se aplica solo: la persona elige. */
  | { state: "proposed"; products: Product[] }
  | { state: "none" };

const MOST_PROPOSED = 3;
/** Diferencia con que una medida de la ficha y la de un producto siguen siendo la misma. */
const SAME_MM = 30;

export function sheetRows(list: CodeList): SheetRow[] {
  const details = new Map(list.details.map((item) => [item.code, item]));
  return list.items.map(({ code, name }) => ({ ...(details.get(code) ?? blank(code)), name }));
}
const blank = (code: string): SheetDetail => ({
  code,
  brand: null,
  model: null,
  quantity: null,
  size: null,
  mm: null,
});

/** Primero marca y modelo; después, el código del modelo; al final, lo que se parece. */
export function matchRow(row: SheetRow, products: readonly Product[]): RowMatch {
  const real = products.filter((product) => !product.generic && sameBrand(row, product));
  const said = row.model;
  if (said !== null) {
    const same = real.filter(({ model }) => model !== null && meet(keysOf(model), keysOf(said)));
    // Escrito con otros números, o con otras medidas, puede ser otro equipo: se propone.
    const certain = same.filter(
      ({ model, dims }) =>
        meet(exactKeys(model ?? ""), exactKeys(said)) && fits(row.mm, dims) !== false,
    );
    const branded = certain.filter(({ brand }) => brand !== null && row.brand !== null);
    if (same.length === 1 && branded[0]) {
      return { state: "matched", by: "model", product: branded[0] };
    }
    // Sin marca, el modelo tiene que parecer un código: "600" lo puede usar cualquiera.
    if (same.length === 1 && certain[0] && [...keysOf(said)].some(isCode)) {
      return { state: "matched", by: "code", product: certain[0] };
    }
    if (same.length > 0) return { state: "proposed", products: same.slice(0, MOST_PROPOSED) };
  }
  const alike = real
    .map((product) => ({ product, score: likeness(row, product) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_PROPOSED)
    .map(({ product }) => product);
  return alike.length > 0 ? { state: "proposed", products: alike } : { state: "none" };
}

const keysOf = (model: string): Set<string> =>
  new Set([...modelCodes(model)].filter((key) => key !== ""));
/** Con sus números separados: "HC 1.5" no es "HC 15", ni "6-1/1" es "61/1". */
function exactKeys(model: string): Set<string> {
  const keys = keysOf(model);
  const parts = [model.replace(/\([^)]*\)/g, " "), ...(model.match(/\([^)]*\)/g) ?? [])];
  return new Set(
    parts.flatMap((part) => {
      const key = plain(part).replaceAll(" ", "");
      return keys.has(key) ? [`${key}:${(part.match(/\d+/g) ?? []).join(".")}`] : [];
    }),
  );
}
const meet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  [...a].some((key) => b.has(key));
/** Letras y números, o un número largo de catálogo. */
const isCode = (key: string): boolean =>
  key.length >= 4 && /\d/.test(key) && (/[a-z]/.test(key) || key.length >= 6);

/**
 * Una marca escrita manda: un producto de otra marca no es ese equipo. "Electrolux" y "Electrolux
 * Professional" son la misma: una empieza con las palabras completas de la otra.
 */
function sameBrand(row: SheetRow, { brand }: Product): boolean {
  if (row.brand === null || brand === null) return true;
  const [a, b] = [`${plain(row.brand)} `, `${plain(brand)} `];
  return a.startsWith(b) || b.startsWith(a);
}

/** ¿Son las mismas medidas? null: falta una de las dos. */
function fits(mm: SheetDetail["mm"], dims: Product["dims"]): boolean | null {
  if (mm === null || dims === null) return null;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_MM;
  return near(mm.w, dims.w) && near(mm.d, dims.d) && (mm.h === null || near(mm.h, dims.h));
}

/** Palabras que no dicen qué equipo es. */
const EMPTY = new Set(["de", "del", "la", "el", "los", "las", "para", "con", "en", "y", "a", "un"]);
const wordsOf = (text: string): Set<string> =>
  new Set(
    plain(text)
      .split(" ")
      .filter((word) => word.length > 1 && !EMPTY.has(word)),
  );

/** Cuánto se parece por su descripción. 0: es otra cosa. */
function likeness(row: SheetRow, product: Product): number {
  const kind = classifyEquipment({ label: row.name });
  if (kind === "unknown" || kindOfProduct(product) !== kind) return 0;
  const has = countsOf(product.name);
  const wants = Object.entries(countsOf(row.name));
  if (wants.some(([part, count]) => has[part] !== undefined && has[part] !== count)) return 0;
  const fit = fits(row.mm, product.dims);
  if (fit === false) return 0;
  const words = wordsOf(row.name);
  const shared = [...wordsOf(`${product.name} ${product.category}`)].filter((w) => words.has(w));
  return 1 + shared.length + (fit ? 4 : 0) + (row.brand !== null && product.brand ? 2 : 0);
}

/** La ficha dice una cantidad y en el plano hay otra. */
export interface WrongCount {
  code: string;
  name: string;
  sheet: number;
  plan: number;
}

/**
 * Las cantidades que no cuadran. `pieces`: como quedaron con lo que corrigió la persona. `open`: lo
 * escrito sin su dibujo que nadie ha contestado; también está en el plano. Lo que no está en uno de los
 * dos lo dice `matchList`.
 */
export function wrongCounts(
  list: CodeList,
  pieces: readonly ImportPiece[],
  open: readonly LooseText[],
): WrongCount[] {
  const planned = new Map<string, number>();
  const add = (code: string, count: number): void => {
    const row = rowFor(code, list);
    if (row) planned.set(row.code, (planned.get(row.code) ?? 0) + count);
  };
  for (const piece of pieces) for (const code of new Set(codesOf(piece))) add(code, 1);
  for (const { kind, subject, at } of open) if (kind === "code") add(subject, at.length);
  return sheetRows(list).flatMap(({ code, name, quantity }) => {
    const plan = planned.get(code);
    return plan === undefined || quantity === null || quantity === plan
      ? []
      : [{ code, name, sheet: quantity, plan }];
  });
}

// ---------- Lo que leyó la IA de una foto ----------

interface Copied {
  brand: string | null;
  model: string | null;
  quantity: number | null;
  size: string | null;
}

/** Lo que copió la IA, revisado con código: las medidas solo valen si traen su unidad. */
export function detailFrom(code: string, { brand, model, quantity, size }: Copied): SheetDetail {
  const count = quantity !== null && Number.isInteger(quantity) && quantity >= 0 ? quantity : null;
  return {
    code,
    brand: tidy(brand),
    model: tidy(model),
    quantity: count !== null && count <= 999 ? count : null,
    size: tidy(size),
    mm: size === null ? null : sidesOf(size),
  };
}
const tidy = (text: string | null): string | null => {
  const clean = (text ?? "").trim().slice(0, 60).trim();
  return /[\p{L}\d]/u.test(clean) ? clean : null;
};

const UNITS: Readonly<Record<string, number>> = { mm: 1, cm: 10, m: 1000 };
/** "850 x 780 x 1050 mm" → milímetros. Sin unidad no se adivina. */
function sidesOf(text: string): SheetDetail["mm"] {
  const found =
    /^(\d{1,5}(?:[.,]\d{1,3})?) ?[x×*] ?(\d{1,5}(?:[.,]\d{1,3})?)(?: ?[x×*] ?(\d{1,5}(?:[.,]\d{1,3})?))? ?(mm|cm|m)\.?$/i.exec(
      text.trim(),
    );
  const scale = UNITS[found?.[4]?.toLowerCase() ?? ""];
  if (!found || scale === undefined) return null;
  const [w, d, h] = [found[1], found[2], found[3]].map((side) => {
    if (side === undefined) return null;
    const thousands = scale === 1 && /^\d{1,2}[.,]\d{3}$/.test(side);
    const value = Number(thousands ? side.replace(/[.,]/, "") : side.replace(",", "."));
    const mm = Math.round(value * scale);
    return mm >= 20 && mm <= 15_000 ? mm : NaN;
  });
  if (!w || !d || Number.isNaN(h)) return null;
  return { w, d, h: h ?? null };
}

/** El mismo código en dos filas: las cantidades se suman y lo que se contradice no se elige. */
export function together(a: SheetDetail, b: SheetDetail): SheetDetail {
  const same = <T>(x: T, y: T): T | null => (JSON.stringify(x) === JSON.stringify(y) ? x : null);
  const said = (x: string | null, y: string | null): string | null =>
    (x ?? "").toLowerCase() === (y ?? "").toLowerCase() ? x : null;
  return {
    code: a.code,
    brand: said(a.brand, b.brand),
    model: said(a.model, b.model),
    quantity: a.quantity === null || b.quantity === null ? null : a.quantity + b.quantity,
    size: same(a.size, b.size),
    mm: same(a.mm, b.mm),
  };
}
export const saysMore = ({ code: _code, ...rest }: SheetDetail): boolean =>
  Object.values(rest).some((value) => value !== null);
