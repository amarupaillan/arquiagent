import type { WebResult } from "./firecrawl.ts";
import { type Kind, kindOf, plain } from "./kinds.ts";
import { modelOf } from "./page.ts";
import { isNever, publicUrl, siteOf } from "./sites.ts";

/** Una empresa en cuyo sitio se buscan los equipos. */
export interface Supplier {
  site: string;
  name: string;
}

interface Known extends Supplier {
  also: readonly string[];
}
/** Las que el dueño nombró como principales. Las demás se buscan por su nombre. */
const KNOWN: readonly Known[] = [
  { site: "truemfg.com", name: "True", also: ["true manufacturing", "true refrigeration"] },
  { site: "rational-online.com", name: "Rational", also: ["rational ag"] },
  { site: "unox.com", name: "Unox", also: [] },
];
export const SUGGESTED: readonly Supplier[] = KNOWN.map(({ site, name }) => ({ site, name }));

export const knownSupplier = (name: string): Supplier | null => {
  const wanted = plain(name);
  const found = KNOWN.find((item) => plain(item.name) === wanted || item.also.includes(wanted));
  return found ? { site: found.site, name: found.name } : null;
};

/** "unox.com" o "https://www.unox.com/es_cl". null: no es una dirección. */
export function siteIn(text: string): string | null {
  const raw = text.trim();
  if (!/^(?:https?:\/\/)?[a-z\d-]+(?:\.[a-z\d-]+)+(?:[/?#]\S*)?$/i.test(raw)) return null;
  const url = publicUrl(/^https?:/i.test(raw) ? raw : `https://${raw}`);
  return url && !isNever(url) ? siteOf(url) : null;
}

/** "rational-online.com" se llama "Rational online" hasta que alguien le ponga otro nombre. */
export const nameOfSite = (site: string): string => {
  const known = KNOWN.find((item) => item.site === site);
  const word = (site.split(".")[0] ?? site).replace(/-+/g, " ").trim();
  return known?.name ?? word.charAt(0).toUpperCase() + word.slice(1);
};

// ── Con qué palabras se busca ──────────────────────────────────

interface Term {
  /** Como lo dice la persona. */
  words: RegExp;
  /** Como lo llaman los fabricantes, que publican en inglés. */
  english: string;
  /** Lo que tiene que decir una página para ser de eso. */
  must: RegExp;
  category?: string;
}

/** Lo específico va antes: "mesón refrigerado" no es un refrigerador. */
const TERMS: readonly Term[] = [
  {
    words: /\babatidor/,
    english: "blast chiller",
    must: /\bblast\b|abatidor|abbattitor/,
    category: "abatidor",
  },
  {
    words: /\bhornos? (?:combi|combinad|mixt)|\bcombi\b/,
    english: "combi oven",
    must: /combi/,
  },
  { words: /\bconvec/, english: "convection oven", must: /convec/ },
  {
    words: /\bhornos? (?:rapid|speed|de alta velocidad)/,
    english: "speed oven",
    must: /\bspeed\b|rapid/,
  },
  { words: /\bhornos?.* pizzas?\b/, english: "pizza oven", must: /pizza/ },
  { words: /\bhornos?\b/, english: "oven", must: /\bovens?\b|\bhornos?\b/ },
  {
    words: /\bbajo (?:meson|mostrador|cubierta|mesada)|\bmeson(?:es)? refrigerad/,
    english: "undercounter refrigerator",
    must: /undercounter|worktop|bajo (?:meson|mostrador)|meson refrigerad/,
  },
  {
    words: /\bmesas? (?:de )?(?:preparacion|prep|fria|ensaladas?|pizza)|\bsaladette/,
    english: "food prep table",
    must: /\bprep\b|preparacion|saladette/,
    category: "mesa de preparación",
  },
  {
    words: /\bvitrinas?\b|\bvisi ?coolers?\b|\bexhibidor/,
    english: "glass door merchandiser",
    must: /merchandis|display|vitrina|exhibidor/,
  },
  { words: /\bcongelador|\bfreezers?\b/, english: "freezer", must: /freezer|congelador/ },
  {
    words: /\brefrigerador|\bheladeras?\b|\bneveras?\b/,
    english: "reach-in refrigerator",
    must: /reach in|refrigerators?\b|refrigerador/,
  },
  {
    words: /\bmaquinas? (?:de|para) hielo\b|\bfabricador.* hielo\b/,
    english: "ice machine",
    must: /\bice\b|hielo/,
  },
  { words: /\bfreidora/, english: "fryer", must: /\bfryers?\b|freidora/ },
  { words: /\bplanchas?\b/, english: "griddle", must: /griddle|plancha/ },
  { words: /\bparrillas?\b/, english: "charbroiler grill", must: /broiler|\bgrill\b|parrilla/ },
  { words: /\bsalamandra/, english: "salamander", must: /salamand/ },
  { words: /\bbanos? maria\b/, english: "bain marie", must: /bain|\bbano maria/ },
  { words: /\bcampanas?\b/, english: "exhaust hood", must: /\bhoods?\b|campana/ },
  {
    words: /\bsarten(?:es)? (?:basculante|volcable)|\bmarmitas?\b/,
    english: "tilting pan kettle",
    must: /\bivario\b|tilting|braising|kettle|marmita|basculante/,
    category: "sartén basculante",
  },
  {
    words: /\bfermentador|\bcamaras? de (?:fermentacion|leudado)/,
    english: "proofer",
    must: /\bproof|ferment|leud/,
    category: "fermentadora",
  },
  {
    words: /\bmantenedor|\bgabinetes? calientes?\b|\bcamaras? calientes?\b/,
    english: "hot holding cabinet",
    must: /holding|preserv|mantenedor/,
    category: "mantenedor caliente",
  },
  { words: /\blavavajillas?\b/, english: "dishwasher", must: /dish ?wash|lavavajilla/ },
  { words: /\blavafondos?\b/, english: "commercial sink", must: /\bsinks?\b|lavafondo/ },
  { words: /\bbatidoras?\b/, english: "mixer", must: /\bmixers?\b|batidora/ },
  { words: /\bcocinas?\b|\bfogon/, english: "range", must: /\branges?\b|cocina/ },
];

export interface Wanted {
  /** Lo que se le pide al sitio, en orden. El segundo se usa si el primero no trae nada. */
  words: string[];
  must: RegExp;
  kind: Kind;
}

const OTHER: Kind = { category: "equipo", family: "equipment", mount: "floor", haven: null };
const EMPTY = new Set("de del la el los las un una para con por en y o que como".split(" "));

/** De lo que dijo la persona a lo que entiende el sitio de un fabricante. */
export function wantedOf(query: string): Wanted {
  const said = plain(query);
  const code = modelOf(query.toUpperCase());
  const term = TERMS.find((item) => item.words.test(said));
  const kind = {
    ...(kindOf(query) ?? OTHER),
    ...(term?.category ? { category: term.category } : {}),
  };
  // Un código dice exactamente cuál es: lo demás sobra.
  if (code) return { words: [code], must: new RegExp(plain(code)), kind };
  if (term) return { words: [term.english, query], must: term.must, kind };
  const words = said.split(" ").filter((word) => word.length > 2 && !EMPTY.has(word));
  return { words: [query], must: new RegExp(words.join("|") || "(?!)"), kind };
}

// ── Qué páginas son de un equipo ───────────────────────────────

/** Partes del sitio donde no hay fichas. */
const ELSEWHERE =
  /^(?:blog|news|noticias|press|support|soporte|service|servicio|accessor\w*|accesorios|parts|repuestos|manuals?|resources?|resource-center|applications?|recipes?|recetas|contact\w*|about\w*|careers?|events?|benefits|funktionen|functions|downloads?|terms.*|privacy.*|legal|cart|login|search|tag|author|wp-content|discover-\w+)$/i;
const LOCALE = /^[a-z]{2}(?:[-_][a-z]{2})?$/i;
const PRODUCT = /^(?:products?|productos?|prodotti|produkte?)$/i;
const MODELS = /^(?:models|modelos|tamanos)$/i;

interface Page {
  url: URL;
  title: string;
  key: string;
  product: boolean;
  score: number;
}

/** Las páginas de un sitio que son fichas de lo pedido, una por equipo y no una por idioma. */
export function pagesOf(
  site: string,
  results: readonly WebResult[],
  must: RegExp,
  max: number,
): Array<{ url: URL; title: string }> {
  const best = new Map<string, Page>();
  for (const result of results) {
    const page = judge(site, result, must);
    if (!page) continue;
    const other = best.get(page.key);
    if (!other || page.score > other.score) best.set(page.key, page);
  }
  const pages = [...best.values()];
  // Con fichas a mano, las páginas generales sobran.
  const products = pages.filter((page) => page.product);
  return (products.length > 0 ? products : pages)
    .slice(0, max)
    .map(({ url, title }) => ({ url, title }));
}

function judge(site: string, result: WebResult, must: RegExp): Page | null {
  const url = publicUrl(result.url);
  if (!url || isNever(url) || siteOf(url) !== site || /\.pdf$/i.test(url.pathname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const locale = LOCALE.test(parts[0] ?? "") ? (parts.shift() ?? "") : "";
  const last = parts.at(-1) ?? "";
  if (last === "" || parts.some((part) => ELSEWHERE.test(part))) return null;
  const models = MODELS.test(last);
  const code = /\d/.test(last) && /[a-z]/i.test(last);
  const named = must.test(plain(`${parts.join(" ")} ${result.title}`));
  // La descripción de una lista de modelos nombra también a los otros equipos de la marca.
  const described = !models && must.test(plain(result.about ?? ""));
  if (!named && !described) return null;
  return {
    url,
    title: result.title || last.replace(/[-_]+/g, " ").toUpperCase(),
    key: parts.join("/").toLowerCase(),
    product: code || models || parts.slice(0, -1).some((part) => PRODUCT.test(part)),
    // Con título se sabe qué es; fuera de Estados Unidos las medidas vienen en milímetros.
    score:
      (result.title ? 4 : 0) +
      (/^es/i.test(locale) ? 2 : 0) +
      (/^(?:us|en[-_]us)/i.test(locale) ? 0 : 1),
  };
}

// ── Lo que la persona le dice al buscador ──────────────────────

export interface Ask {
  /** Empresas que nombró para agregar. */
  companies: string[];
  /** Equipos que pidió buscar. */
  wanted: string[];
  /** Si dijo en cuáles buscar: "abatidores en True". */
  only: Supplier[];
}

const MAX_WANTED = 3;
const MAX_COMPANIES = 12;
const SEARCH =
  /(?:^|[\s.,;:¡!])(?:b[uú]sca(?:me|nos|r|rme)?|b[uú]sque(?:me|nos)?|encu[eé]ntra(?:me)?|encontrar|mu[eé]stra(?:me)?|mu[eé]stre(?:me)?|quiero ver|necesito)\s+/i;
const COMPANIES =
  /\b(?:empresas?|proveedor(?:es)?|marcas?|fabricantes?)\b|^\s*(?:agreg\w*|a[ñn]ad\w*|sum[ae]\w*)\b/i;
const LEAD =
  /^.*?(?:\b(?:empresas?|proveedor(?:es)?|marcas?|fabricantes?)\b(?:\s+(?:principales|que usamos|que ocupamos))?(?:\s+(?:son|es|a|como))?|\b(?:agreg\w*|a[ñn]ad\w*|sum[ae]\w*)\b(?:\s+(?:a|la|el|también))*)\s*:?\s*/i;
const FILLER = [
  /\b(?:equipos?|productos?|cosas?|algo|modelos?) (?:de|con|como) (?:este|ese|tal) (?:estilo|tipo)\b/gi,
  /\b(?:equipos?|productos?|cosas?|algo) (?:como|tipo)\b/gi,
  /\bpor ejemplo\b|\bpor favor\b|\bcomo por\b|\betc(?:[eé]tera)?\b\.?/gi,
];

const split = (text: string): string[] =>
  text
    .split(/[,;\n]+|\s+(?:y|e)\s+|\.(?=\s|$)/i)
    .map((part) => part.trim().replace(/^[:\s¡!¿?"'“”]+|[:\s¡!¿?"'“”]+$/g, ""))
    .filter((part) => part !== "");

/**
 * "Las empresas son True y Unox. Busca abatidores en True." Se separa con reglas, sin IA: lo que se
 * entendió se muestra, y la persona lo corrige.
 */
export function readAsk(said: string, suppliers: readonly Supplier[]): Ask {
  const verb = SEARCH.exec(said);
  const before = verb ? said.slice(0, verb.index) : said;
  const onlyCompanies = !verb && COMPANIES.test(said);
  const companies =
    COMPANIES.test(before) || onlyCompanies
      ? split(before.replace(LEAD, ""))
          .map((name) =>
            name.replace(
              /^(?:(?:la|el|los|las|a|son|también|empresas?|marcas?|proveedor(?:es)?)\s+)+/i,
              "",
            ),
          )
          .filter((name) => name.length > 1 && name.length <= 60 && !/^(?:ya|estas?)$/i.test(name))
          .slice(0, MAX_COMPANIES)
      : [];
  if (onlyCompanies) return { companies, wanted: [], only: [] };

  let rest = verb ? said.slice(verb.index + verb[0].length) : said;
  for (const filler of FILLER) rest = rest.replace(filler, " ");
  const everyone = [...suppliers, ...SUGGESTED];
  const { text, only } = whereIn(rest, everyone);
  const wanted = split(text)
    .map((part) => part.replace(/^(?:(?:un|una|unos|unas|el|la|los|las|de|como)\s+)+/i, "").trim())
    .filter((part) => plain(part).length > 2)
    .slice(0, MAX_WANTED);
  return { companies, wanted, only };
}

/** "abatidores en True y Unox": las empresas se nombran al final. */
function whereIn(text: string, suppliers: readonly Supplier[]): { text: string; only: Supplier[] } {
  const match = /\s(?:en|de)\s+(?:la p[aá]gina de\s+|las p[aá]ginas de\s+)?([^:]+)$/i.exec(text);
  if (!match) return { text, only: [] };
  const names = split(match[1] ?? "");
  const found = names.map(
    (name) =>
      suppliers.find((item) => plain(item.name) === plain(name) || item.site === siteIn(name)) ??
      null,
  );
  if (found.length === 0 || found.some((item) => item === null)) return { text, only: [] };
  const only = new Map(found.flatMap((item) => (item ? [[item.site, item] as const] : [])));
  return { text: text.slice(0, match.index), only: [...only.values()] };
}
