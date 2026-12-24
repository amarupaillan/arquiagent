import { plain } from "./kinds.ts";

/** Un precio tal como lo dice una página. */
export interface FoundPrice {
  amount: number;
  currency: Currency;
  /** Si trae el IVA. `unknown`: la página no lo dice, y no se supone. */
  vat: "included" | "excluded" | "unknown";
  /** La frase de donde salió. */
  quote: string;
}
export type Currency = "CLP" | "USD" | "EUR";

export const IVA = 0.19;

const NUMBER = String.raw`\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const BEFORE = String.raw`CLP|USD|US\$|U\$S|EUR|€|\$`;
const AFTER = String.raw`CLP|USD|EUR|€|pesos(?: chilenos)?`;
const MONEY = new RegExp(
  String.raw`(?<![\p{L}\d$.,])(?:(${BEFORE})\s?\$?\s?(${NUMBER})(?![\d])(?:\s?(${AFTER})(?!\p{L}))?|(${NUMBER})\s?(${AFTER})(?!\p{L}))`,
  "giu",
);

/** Lo que va justo antes de un número que no es el precio del equipo. */
const NOT_BEFORE =
  /(?:cuotas?|mensual|arriendo|alquiler|rental|env[ií]o|despacho|flete|shipping|delivery|ahorr\w*|save|descuento|discount|cup[oó]n|antes|normal|was|rrp|garant[ií]a|repuestos?|accesorios?|instalaci[oó]n|sobre|over|m[ií]nim[oa])[^\d]{0,24}$|\d\s*(?:x|cuotas? de)\s*$/i;
const NOT_AFTER =
  /^\s*(?:\/|al mes|por mes|mensual|per month|a month|por d[ií]a|c\/u de|de descuento|off\b|%)/i;
const EXCLUDED =
  /\+\s?iva|m[aá]s iva|sin iva|s\/\s?iva|iva no incl|no incluye iva|(?<!peso )\bneto\b|ex(?:cl\w*)?\.? (?:iva|vat|tax)/i;
const INCLUDED = /iva incl|incl\w*\.? (?:el )?(?:iva|vat|tax)|con iva|c\/\s?iva|(?:vat|tax) incl/i;

const LIMITS: Record<Currency, readonly [number, number]> = {
  CLP: [5_000, 500_000_000],
  USD: [10, 500_000],
  EUR: [10, 500_000],
};

/** Solo "$" no dice de qué país: vale como peso chileno en un sitio .cl, y en los demás no se adivina. */
function currencyOf(sign: string, after: string, site: string): Currency | null {
  const named = `${sign} ${after}`.toUpperCase();
  if (/CLP|PESOS/.test(named)) return "CLP";
  if (/USD|US\$|U\$S/.test(named)) return "USD";
  if (/EUR|€/.test(named)) return "EUR";
  return site.endsWith(".cl") ? "CLP" : null;
}

function amountOf(raw: string, currency: Currency): number | null {
  const text = raw.replace(/\s/g, "");
  const cents = /[.,](\d{1,2})$/.exec(text);
  const whole = (cents ? text.slice(0, cents.index) : text).replace(/[.,]/g, "");
  const amount = Number(whole) + (cents && currency !== "CLP" ? Number(`0.${cents[1]}`) : 0);
  const [min, max] = LIMITS[currency];
  return Number.isFinite(amount) && amount >= min && amount <= max ? amount : null;
}

/** Hasta dónde se busca después del nombre: más abajo suelen venir otros productos. */
const NEAR = 2_500;

/**
 * El precio que un texto le pone a un producto. null: no lo dice, o dice varios distintos y elegir uno
 * sería adivinar. El mismo precio con y sin IVA cuenta como uno.
 */
export function readPrice(raw: string, site: string, title = ""): FoundPrice | null {
  const text = raw.replace(/\s+/g, " ");
  const start = title.length > 5 ? text.toLowerCase().indexOf(title.toLowerCase()) : -1;
  const part = text.slice(Math.max(0, start), Math.max(0, start) + NEAR);
  const found: FoundPrice[] = [];
  for (const match of part.matchAll(MONEY)) {
    const [whole, sign = "", first, unit = "", second, lone = ""] = match;
    const currency = currencyOf(sign, `${unit}${lone}`, site);
    if (currency === null) continue;
    const amount = amountOf(first ?? second ?? "", currency);
    const end = match.index + whole.length;
    const before = part.slice(Math.max(0, match.index - 50), match.index);
    const after = part.slice(end, end + 40);
    if (amount === null || NOT_BEFORE.test(before) || NOT_AFTER.test(after)) continue;
    // Lo que sigue a otro precio es de ese otro.
    const mine = after.split(/[$€]|\b(?:CLP|USD|EUR)\b/)[0] ?? "";
    const vat = EXCLUDED.test(mine)
      ? "excluded"
      : INCLUDED.test(mine)
        ? "included"
        : EXCLUDED.test(before.slice(-14))
          ? "excluded"
          : INCLUDED.test(before.slice(-18))
            ? "included"
            : "unknown";
    found.push({ amount, currency, vat, quote: `${whole}${mine}`.trim().slice(0, 80) });
  }
  return onlyOne(found);
}

function onlyOne(found: readonly FoundPrice[]): FoundPrice | null {
  const distinct = found.filter(
    (item, i) =>
      found.findIndex(
        (other) => other.amount === item.amount && other.currency === item.currency,
      ) === i,
  );
  const [one, two, ...rest] = distinct;
  if (!one || rest.length > 0) return null;
  if (!two) {
    // Repetido en la página, basta con que una vez diga si trae IVA.
    return found.find((item) => item.vat !== "unknown") ?? one;
  }
  const [low, high] = one.amount < two.amount ? [one, two] : [two, one];
  const taxed = low.currency === "CLP" && high.currency === "CLP";
  const ratio = high.amount / low.amount;
  return taxed && Math.abs(ratio - 1 - IVA) < 0.002 ? { ...low, vat: "excluded" } : null;
}

/** Neto en pesos, que es como cotiza la app. null: la página no dice si trae IVA, o no está en pesos. */
export function netPesos({ amount, currency, vat }: FoundPrice): number | null {
  if (currency !== "CLP" || vat === "unknown") return null;
  return vat === "excluded" ? amount : Math.round(amount / (1 + IVA));
}

// ── De varios precios, uno aproximado ──────────────────────────

/** Un sitio que dice cuánto vale. */
export interface Offer {
  url: string;
  site: string;
  title: string;
  price: FoundPrice;
  /** Es el mismo modelo, y no uno parecido. */
  exact: boolean;
}

export interface Estimate {
  /** `model`: precios de ese mismo modelo. `similar`: de equipos parecidos, solo para hacerse una idea. */
  basis: "model" | "similar";
  currency: Currency;
  /** `net`: sin IVA. `as_published`: las páginas no dicen si lo traen. */
  tax: "net" | "as_published";
  low: number;
  typical: number;
  high: number;
  /** De dónde salió cada uno. Sin fuente no hay precio (regla 2 de CONTEXT). */
  offers: Offer[];
}

/** Con menos equipos parecidos que esto, un rango no dice nada. */
const MIN_SIMILAR = 3;

export function estimateFrom(offers: readonly Offer[]): Estimate | null {
  const exact = offers.filter((offer) => offer.exact);
  if (exact.length > 0) return summarize(exact, "model");
  const best = summarize(offers, "similar");
  return best && best.offers.length >= MIN_SIMILAR ? best : null;
}

/** Monedas distintas no se mezclan ni se convierten: el cambio del día sería otro dato sin fuente. */
function summarize(offers: readonly Offer[], basis: Estimate["basis"]): Estimate | null {
  const groups = (["CLP", "USD", "EUR"] as const).map((currency) =>
    offers.filter(({ price }) => price.currency === currency),
  );
  // Pesos si hay; si no, la moneda con más precios.
  const group = groups[0]?.length ? groups[0] : [...groups].sort((a, b) => b.length - a.length)[0];
  const [first] = group ?? [];
  if (!group || !first) return null;
  const known = group.filter(({ price }) => netPesos(price) !== null);
  const used = known.length > 0 ? known : group;
  const values = used.map(({ price }) => netPesos(price) ?? price.amount).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const typical =
    values.length % 2 === 1
      ? (values[middle] ?? 0)
      : ((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2;
  return {
    basis,
    currency: first.price.currency,
    tax: known.length > 0 ? "net" : "as_published",
    low: values[0] ?? 0,
    typical: Math.round(typical),
    high: values.at(-1) ?? 0,
    offers: [...used],
  };
}

/** Un repuesto o uno usado no dice cuánto vale el equipo. */
const NOT_THE_PRODUCT =
  /\b(?:repuestos?|accesorios?|spare|parts?|bandejas?|parrilla para|junta|gasket|filtros? para|manual|usad[oa]s?|segunda mano|used|refurbished|reacondicionad[oa]|arriendo|arrienda|rental)\b/;
export const isTheProduct = (title: string): boolean => !NOT_THE_PRODUCT.test(plain(title));
