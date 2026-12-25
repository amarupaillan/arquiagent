import type { WebResult } from "./firecrawl.ts";
import { type Kind, kindOf, plain } from "./kinds.ts";
import { modelOf } from "./model-code.ts";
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

/** Marca de un fabricante conocido: su sitio solo vende lo suyo. */
export const brandOfSite = (site: string): string | null =>
  KNOWN.find((item) => item.site === site)?.name ?? null;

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

/** Ahí publican en español. */
export const inSpanish = (site: string): boolean =>
  /\.(?:cl|es|mx|ar|co|pe|uy|ec|bo|py)$/.test(site);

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
  /**
   * Lo que se le pide al sitio, en orden, y lo que tiene que decir una página para servir. El
   * siguiente se usa si el anterior no trae nada.
   */
  tries: Array<{ words: string; must: RegExp }>;
  kind: Kind;
}

const OTHER: Kind = { category: "equipo", family: "equipment", mount: "floor", haven: null };
const EMPTY = new Set("de del la el los las un una para con por en y o que como".split(" "));
/** "380V", "20L" o "GN1/1" son datos del equipo, no su código. */
const MEASURE =
  /^(?:\d+(?:[.,/-]\d+)*(?:V|KV|W|KW|L|LT|LTS|KG|G|HZ|CM|MM|M|MT|MTS|GN|BTU|HP|A|PH)|GN\d.*|\d+F(?:ASES)?)$/;

/** De lo que dijo la persona a lo que entiende el sitio de un fabricante. */
export function wantedOf(query: string): Wanted {
  const said = plain(query);
  const code = query
    .toUpperCase()
    .split(/\s+/)
    .map((word) => modelOf(word))
    .find((word) => word !== null && !MEASURE.test(word));
  const term = TERMS.find((item) => item.words.test(said));
  const kind = {
    ...(kindOf(query) ?? OTHER),
    ...(term?.category ? { category: term.category } : {}),
  };
  const words = said.split(" ").filter((word) => word.length > 2 && !EMPTY.has(word));
  const general = term
    ? [
        { words: term.english, must: term.must },
        { words: query, must: term.must },
      ]
    : // `plain` deja solo letras, números y espacios: no hay símbolos de expresión regular.
      // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
      [{ words: query, must: new RegExp(words.join("|") || "(?!)") }];
  // Un código dice exactamente cuál es: va primero.
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  const exact = code ? [{ words: code, must: new RegExp(plain(code)) }] : [];
  return { tries: [...exact, ...general], kind };
}

// ── Qué páginas son de un equipo ───────────────────────────────

/** Partes del sitio donde no hay fichas. */
const ELSEWHERE =
  /^(?:blog|news|noticias|press|support|soporte|service|servicio|accessor\w*|accesorios|parts|repuestos|manuals?|resources?|resource-center|applications?|recipes?|recetas|contact\w*|about\w*|careers?|events?|benefits|funktionen|functions|downloads?|terms.*|privacy.*|legal|cart|login|search|tag|author|wp-content|discover-\w+)$/i;
const LOCALE = /^[a-z]{2}(?:[-_][a-z]{2})?$/i;
const PRODUCT = /^(?:products?|productos?|prodotti|produkte?)$/i;
const MODELS = /^(?:models|modelos|tamanos)$/i;

/** true: parece la ficha de un equipo. false: puede llevar a una. null: ahí no hay fichas. */
export function isProductPath(url: URL): boolean | null {
  const parts = url.pathname.split("/").filter(Boolean);
  if (LOCALE.test(parts[0] ?? "")) parts.shift();
  if (parts.some((part) => ELSEWHERE.test(part))) return null;
  const bare = (parts.at(-1) ?? "").replace(/%[\da-f]{2}/gi, "");
  const code = /\d/.test(bare) && /[a-z]/i.test(bare);
  return code || parts.slice(0, -1).some((part) => PRODUCT.test(part));
}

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
): Array<{ url: URL; title: string; product: boolean }> {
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
    .map(({ url, title, product }) => ({ url, title, product }));
}

function judge(site: string, result: WebResult, must: RegExp): Page | null {
  const url = publicUrl(result.url);
  if (!url || isNever(url) || siteOf(url) !== site || /\.pdf$/i.test(url.pathname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const locale = LOCALE.test(parts[0] ?? "") ? (parts.shift() ?? "") : "";
  const last = parts.at(-1) ?? "";
  if (last === "" || parts.some((part) => ELSEWHERE.test(part))) return null;
  const models = MODELS.test(last);
  // Una letra con tilde viaja como "%C3%A4": esos números no son un código.
  const bare = last.replace(/%[\da-f]{2}/gi, "");
  const code = /\d/.test(bare) && /[a-z]/i.test(bare);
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
  /** Si dijo en cuáles buscar: "abatidores en True". Pueden no estar todavía en la lista. */
  only: string[];
  /** Pidió sacar una empresa. */
  removing: boolean;
}

const MAX_WANTED = 3;
const MAX_COMPANIES = 12;
const COMPANY = "(?:empresas?|proveedor(?:es)?|marcas?|fabricantes?)";
const ADD = "(?:agreg\\w*|a[ñn]ad\\w*|sum(?:a|ar|e|en|emos)|anot\\w*|incluy\\w*|incluir)";
const SEARCH =
  /(?:^|[\s,:¡!])(?:b[uú]sca(?:me|nos|r|rme)?|b[uú]sque(?:me|nos)?|encu[eé]ntra(?:me)?|encontrar|mu[eé]stra(?:me)?|mu[eé]stre(?:me)?|quiero ver|necesito)\s+/i;
/** Cómo parte una frase que nombra empresas: "Ya, estas son las empresas:", "agrega la marca". */
const LEAD = new RegExp(
  String.raw`^(?:(?:ya|bueno|ok|mira|hola|y|quiero|necesito|puedes?|por favor)[\s,]+)*(?:(?:(?:estas|estos|esas|esos|las|los|la|el|mis|nuestras|nuestros|son)\s+)*(?:principales\s+)?${COMPANY}|${ADD}(?:\s+(?:a|la|las|el|los|también|como|una|esta))*(?:\s+${COMPANY})?)(?![\p{L}])(?:\s+(?:principales|que usamos|que ocupamos))?(?:\s+(?:son|es))?\s*:?\s*`,
  "iu",
);
/** Y cómo termina: "True y Unox son las empresas". */
const TAIL = new RegExp(
  String.raw`\s+son\s+(?:las|los|mis|nuestras|nuestros)\s+${COMPANY}\s*$`,
  "i",
);
const REMOVE = new RegExp(
  String.raw`(?:^|\s)(?:qu[ií]t\w*|saca\w*|saque\w*|borr\w*|elimin\w*)\s+(?:a\s+|de la lista\s+)?(?:la\s+|el\s+|las\s+|los\s+)?|\bya no\b`,
  "i",
);
const FILLER = [
  /\b(?:equipos?|productos?|cosas?|algo|modelos?) (?:de|con|como) (?:este|ese|tal) (?:estilo|tipo)\b/gi,
  /\b(?:equipos?|productos?|cosas?|algo) (?:como|tipo)\b/gi,
  /\bpor ejemplo\b|\bpor favor\b|\betc(?:[eé]tera)?\b\.?/gi,
];

/** Separa una lista. "1,5 metros" no son dos cosas. */
const split = (text: string): string[] =>
  text
    .split(/(?<!\d),|,(?!\d)|[;\n]+|\s+(?:y|e)\s+/i)
    .map((part) => part.trim().replace(/^[:\s¡!¿?"'“”.]+|[:\s¡!¿?"'“”.]+$/g, ""))
    .filter((part) => part !== "");

/**
 * "Las empresas son True y Unox. Busca abatidores en True." Se separa con reglas, sin IA: lo que se
 * entendió se muestra, y la persona lo corrige.
 */
export function readAsk(said: string, suppliers: readonly Supplier[]): Ask {
  const ask: Ask = { companies: [], wanted: [], only: [], removing: false };
  if (REMOVE.test(said)) return { ...ask, removing: true };
  let clean = said;
  for (const filler of FILLER) clean = clean.replace(filler, " ");
  for (const sentence of clean.split(/[.;\n]+(?=\s|$)/)) {
    const verb = LEAD.test(sentence.trim()) ? null : SEARCH.exec(sentence);
    const after = verb ? sentence.slice(verb.index + verb[0].length) : "";
    // "Las empresas son True y Unox, busca abatidores": dos cosas en una frase.
    const lead = verb ?? SEARCH.exec(sentence.trim().replace(LEAD, ""));
    if (verb && !LEAD.test(after)) {
      if (verb.index > 0 && TAIL.test(sentence.slice(0, verb.index).replace(/[\s,:]+$/, ""))) {
        addCompanies(ask, sentence.slice(0, verb.index).replace(/[\s,:]+$/, ""));
      }
      addWanted(ask, after, suppliers);
    } else if (verb) {
      addCompanies(ask, after);
    } else if (LEAD.test(sentence.trim()) || TAIL.test(sentence)) {
      const names = sentence.trim().replace(LEAD, "");
      const cut = lead ? names.slice(0, lead.index) : names;
      addCompanies(ask, cut);
      if (lead) addWanted(ask, names.slice(lead.index + lead[0].length), suppliers);
    } else {
      addWanted(ask, sentence, suppliers);
    }
  }
  return {
    ...ask,
    companies: [...new Set(ask.companies)].slice(0, MAX_COMPANIES),
    wanted: [...new Set(ask.wanted)].slice(0, MAX_WANTED),
    only: [...new Set(ask.only)],
  };
}

function addCompanies(ask: Ask, text: string): void {
  const names = split(text.trim().replace(LEAD, "").replace(TAIL, ""))
    .map((name) => name.replace(/^(?:(?:la|el|los|las|a|son|también)\s+)+/i, ""))
    .filter((name) => name.length > 1 && name.length <= 60 && !/^(?:ya|estas?)$/i.test(name));
  ask.companies.push(...names);
}

function addWanted(ask: Ask, said: string, suppliers: readonly Supplier[]): void {
  const { text, only } = whereIn(said.replace(/[\s.!?]+$/, ""), suppliers);
  const wanted = split(text)
    .map((part) => part.replace(/^(?:(?:un|una|unos|unas|el|la|los|las|de|como)\s+)+/i, "").trim())
    .filter((part) => plain(part).length > 2);
  ask.wanted.push(...wanted);
  if (wanted.length > 0) ask.only.push(...only);
}

const IN = new RegExp(
  String.raw`\s(?:(en)|de|marca)\s+(?:(?:las?\s+)?p[aá]ginas?\s+de\s+)?((?:las?\s+|los\s+)?${COMPANY}\s+)?`,
  "gi",
);

/** "Abatidores en True y Unox": las empresas se nombran al final. */
function whereIn(text: string, suppliers: readonly Supplier[]): { text: string; only: string[] } {
  const known = (name: string): boolean =>
    knownSupplier(name) !== null ||
    siteIn(name) !== null ||
    suppliers.some((item) => plain(item.name) === plain(name));
  for (const match of text.matchAll(IN)) {
    const names = split(text.slice(match.index + match[0].length));
    // "En Zanussi" es una empresa que falta agregar; "en la bodega" o "de acero", no.
    const proper =
      (match[1] !== undefined || match[2] !== undefined) &&
      names.every((name) => /^\p{Lu}/u.test(name) || known(name));
    if (names.length > 0 && (names.every(known) || proper)) {
      return { text: text.slice(0, match.index), only: names };
    }
  }
  return { text, only: [] };
}
