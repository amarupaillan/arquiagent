import { plain } from "../../kinds.ts";
import { modelOf } from "../../model-code.ts";
import { type Format3d, format3d, FORMATS, type Page, readPage, titleOf } from "../../page.ts";
import { readDims } from "../../dims.ts";
import { siteOf } from "../../sites.ts";
import { isProductPath, wantedOf } from "../../suppliers.ts";
import type { Dims, Family, Mount } from "../../types.ts";
import { BrowserError, type PortalPage } from "./browser.ts";
import { COUNT_LINKS, type PageLink, type Snapshot, SNAPSHOT } from "./page-scripts.ts";
import type { Reach, Recipe } from "./recipes.ts";

/** Un equipo del portal con un archivo 3D para bajar. */
export interface PortalItem {
  /** Página donde está. */
  page: string;
  /** Lo que lo distingue de los demás de esa página. null: la página es de este solo equipo. */
  part: string | null;
  title: string;
  model: string | null;
  category: string;
  family: Family;
  mount: Mount | null;
  dims: Dims | null;
  dimsSource: string | null;
  dimsUnclear: boolean;
  file: { url: string; format: Format3d };
}

export interface GatherOptions {
  maxPages?: number;
  maxItems?: number;
  /** Entre página y página, para no cargar el portal. */
  restMs?: number;
}

const MAX_PAGES = 15;
const MAX_DEPTH = 4;
/** Archivos por visita: lo que se pidió, no el catálogo. */
export const MAX_ITEMS = 10;
const REST_MS = 1_500;
const MAX_TEXT = 200_000;
const MAX_LINKS = 1_500;

/** Enlaces que hacen algo o que no llevan a una ficha. Solo se mira: no se compra ni se cambia nada. */
export const NEVER =
  /\b(?:log ?(?:out|off)|sign ?(?:out|off)|abmeld|cerrar sesion|salir|delete|remove|borrar|eliminar|unsubscribe|cart|basket|checkout|order|pedido|bestell|compra|buy|quote|cotiza|profile|perfil|account|settings|password|clave|contrasena|contact|privacy|cookie|imprint|legal|career|news|event|training|webinar)/;
/** Botones que cambian algo. Una dirección que solo se abre puede bastar para hacerlo. */
const ACTS =
  /\b(?:acept|accept|agree\b|agreg|anad|add\b|activar|activat|desactiv|deactivat|enable|disable|apply|aplicar|approv|aprob|assign|asignar|cancel|confirm|conectar|connect|desconect|disconnect|crear|create|dar de|edit(?:ar)?\b|envi(?:ar|e)\b|send|submit|fav\b|favou?rit|wish ?list|follow\b|seguir\b|invit|join|like\b|me gusta|marcar|mark as|modific|publi(?:car|sh)|rechaz|reject|regist(?:rar|ro|er)|renov|renew|request|solicit|reset|restablec|share|compart|subir|upload|suscri|subscribe|transfer|updat|actualiz)/;
export const isAction = (words: string): boolean => NEVER.test(words) || ACTS.test(words);
/** "Ver más", junto a lo que se pidió. */
const READS =
  /^(?:ver|view|see|show|open|abrir|detalles?|details?|mas|more|info|informacion|information|leer|read|ficha|mehr|ansehen|anzeigen)\b/;
/** Partes del portal donde suelen estar los archivos. */
export const SECTION =
  /\b(?:cad|bim|revit|3d|dwg|drawings?|planos?|planning|planificacion|downloads?|descargas?)\b/;
export const CATALOG =
  /\b(?:products?|productos?|produkte|equipment|equipos?|catalog\w*|documents?|media|library)\b/;

interface Stop {
  url: URL;
  score: number;
  depth: number;
}

/** Recorre el portal, con la sesión abierta, y junta los archivos 3D de lo que se pidió. */
export async function gather(
  page: PortalPage,
  recipe: Recipe,
  said: string,
  reach: Reach,
  { maxPages = MAX_PAGES, maxItems = MAX_ITEMS, restMs = REST_MS }: GatherOptions = {},
): Promise<{ items: PortalItem[]; pages: number }> {
  const wanted = wantedOf(said);
  const [exact] = wanted.tries;
  if (!exact) return { items: [], pages: 0 };
  // Si dijo un código, otro modelo no sirve, aunque sea del mismo tipo.
  const isWanted = (text: string): boolean => exact.must.test(plain(text));
  const isNear = (text: string): boolean => wanted.tries.some(({ must }) => must.test(plain(text)));

  const seen = new Set<string>();
  const queue: Stop[] = [];
  const add = (url: URL | null, score: number, depth: number): void => {
    if (!url || score <= 0 || depth > MAX_DEPTH || seen.has(url.href)) return;
    seen.add(url.href);
    queue.push({ url, score, depth });
  };
  for (const start of recipe.start) add(reach.open(start), 100, 0);

  const items = new Map<string, PortalItem>();
  let pages = 0;
  while (queue.length > 0 && pages < maxPages && items.size < maxItems) {
    queue.sort((a, b) => b.score - a.score);
    const stop = queue.shift();
    if (!stop) break;
    if (pages > 0) await pause(restMs);
    pages += 1;
    const shot = await visit(page, stop.url, reach);
    if (!shot) continue;
    seen.add(shot.href);
    for (const item of itemsOn(shot, wanted.kind, isWanted, reach)) {
      const key = plain(item.title);
      const other = items.get(key);
      if (!other || rank(item) < rank(other)) items.set(key, item);
    }
    for (const link of shot.links) {
      const url = reach.open(link.href, shot.href);
      if (!url || fileOf(link, url)) continue;
      const words = plain(`${link.text} ${decoded(url)}`);
      if (isAction(words)) continue;
      // Un botón que no dice qué hace no se abre solo por estar al lado de lo pedido.
      const text = plain(link.text);
      const opens = text === "" ? isProductPath(url) === true : READS.test(text);
      const score =
        (isWanted(words) ? 12 : isNear(words) || (opens && isNear(link.near)) ? 8 : 0) +
        (SECTION.test(words) ? 5 : 0) +
        (CATALOG.test(words) ? 3 : 0);
      add(url, score === 0 ? 0 : score - stop.depth * 0.5, stop.depth + 1);
    }
  }
  return { items: [...items.values()].slice(0, maxItems), pages };
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const rank = ({ file }: PortalItem): number => FORMATS.indexOf(file.format);

export const decoded = (url: URL): string => {
  try {
    return decodeURIComponent(`${url.pathname}${url.search}`);
  } catch {
    return url.pathname;
  }
};

/** null: no abrió, o terminó fuera del portal. Una página que falla no corta la visita. */
export async function visit(page: PortalPage, url: URL, reach: Reach): Promise<Snapshot | null> {
  try {
    await page.goto(url.href);
    // Muchos portales dibujan la página después de cargar.
    let links = -1;
    for (let i = 0; i < 12; i += 1) {
      const now = await page.run<number>(COUNT_LINKS);
      if (now > 0 && now === links) break;
      links = now;
      await pause(300);
    }
    const shot = await page.run<Snapshot>(SNAPSHOT, MAX_TEXT, MAX_LINKS);
    return reach.open(shot.href) ? shot : null;
  } catch (error) {
    if (error instanceof BrowserError && error.reason !== "lost") return null;
    throw error;
  }
}

/** Cómo dice un botón que baja un archivo, cuando la dirección no lo dice: "/download?id=81". */
const SAID: ReadonlyArray<readonly [RegExp, Format3d]> = [
  [/\bglb\b/, "glb"],
  [/\b(?:step|stp)\b/, "step"],
  [/\bfbx\b/, "fbx"],
  [/\b(?:wavefront|obj)\b/, "obj"],
  [/\bdwg\b/, "dwg"],
  [/\b(?:revit|rfa)\b/, "rfa"],
  [/\b(?:sketchup|skp)\b/, "skp"],
  [/\bzip\b/, "zip"],
];

/** Qué archivo 3D baja un enlace. null: ninguno. Lo que trae adentro se revisa al bajarlo. */
export function fileOf(link: PageLink, url: URL): Format3d | null {
  const sure = format3d(url, `${link.near} ${link.text}`);
  if (sure) return sure;
  if (/\.[a-z\d]{2,5}$/i.test(url.pathname)) return null;
  const words = plain(link.text);
  if (ACTS.test(`${words} ${plain(decoded(url))}`)) return null;
  const drops = /\b(?:download|descargar?|bajar|herunterladen)\b/;
  if (!drops.test(words) && !drops.test(plain(decoded(url)))) return null;
  // Lo del propio enlace manda: en la fila pueden estar los botones de otros formatos.
  const said = SAID.find(([name]) => name.test(words)) ?? null;
  if (!said) return null;
  const about = `${words} ${plain(link.near)}`;
  const flat = /\b2 ?d\b/.test(words) || !/\b3 ?d\b|\brevit\b|\bbim\b/.test(about);
  return flat && /^(?:dwg|zip)$/.test(said[1]) ? null : said[1];
}

/** Palabras de un botón, que no son parte del nombre del equipo. */
const BUTTON =
  /\b(?:download|descargar?|bajar|herunterladen|file|archivo|glb|step|stp|dwg|dxf|rfa|revit|bim|skp|sketchup|fbx|obj|zip|pdf|cad|[23] ?-?d|kb|mb|preview|ver|view)\b/giu;
export const nameIn = (text: string): string =>
  text
    .replace(/\d+(?:[.,]\d+)?\s*[KM]B\b/gi, " ")
    .replace(BUTTON, " ")
    .replace(/[|()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:·,]+|[\s\-–—:·,]+$/g, "")
    .slice(0, 120)
    .trim();

function itemsOn(
  shot: Snapshot,
  kind: ReturnType<typeof wantedOf>["kind"],
  isWanted: (text: string) => boolean,
  reach: Reach,
): PortalItem[] {
  const url = new URL(shot.href);
  url.hash = "";
  const found = shot.links.flatMap((link) => {
    const file = reach.open(link.href, shot.href);
    const format = file && fileOf(link, file);
    return file && format ? [{ link, url: file.href, format }] : [];
  });
  if (found.length === 0) return [];
  const read = readPage(url, asPage(shot), shot.title);
  const names = new Set(found.map(({ link }) => plain(nameIn(link.near))));
  const [first = ""] = names;
  // Ficha de un equipo, con uno o varios formatos: el nombre y las medidas son los de la página.
  // Si lo pedido lo nombra la fila y no el título, es una lista a la que le quedó una sola fila.
  const single = names.size === 1 && (isWanted(read.title) || !isWanted(first));
  const named = found.map(({ link, url: file, format }) => {
    const near = nameIn(link.near);
    const title = single ? read.title : titleOf(near || nameIn(link.text) || read.title);
    return { link, file, format, title };
  });
  // En una lista manda lo que dice cada fila. El título de la página vale solo si ninguna fila lo dice:
  // en "CAD, hornos combi" también puede haber una freidora.
  const byRow = named.filter(({ title }) => isWanted(title));
  const about = `${shot.title} ${url.pathname}`;
  const chosen = byRow.length > 0 ? byRow : isWanted(about) ? named : [];
  const best = new Map<string, PortalItem>();
  for (const { link, file, format, title } of chosen) {
    const dims = single
      ? { dims: read.dims, source: read.dimsSource, unclear: read.dimsUnclear }
      : readDims(link.near);
    const item: PortalItem = {
      page: url.href,
      part: single ? null : plain(title).replace(/ /g, "-"),
      title,
      model: modelOf(title),
      category: kind.category,
      family: kind.family,
      mount: kind.mount,
      dims: dims.dims,
      dimsSource: dims.source,
      dimsUnclear: dims.unclear,
      file: { url: file, format },
    };
    const key = plain(title);
    const other = best.get(key);
    if (!other || rank(item) < rank(other)) best.set(key, item);
  }
  return [...best.values()];
}

export const asPage = ({ markdown, title, image, href }: Snapshot): Page => ({
  markdown,
  title,
  image,
  url: href,
});

/**
 * Lo que identifica a un equipo de un portal en la librería. Parte igual que lo encontrado en la web
 * pública, y con la misma dirección que su fuente: así queda como de marca (`certified`) y no se modifica.
 */
export const keyOfItem = ({ page, part }: Pick<PortalItem, "page" | "part">): string =>
  `web:${page}${part === null ? "" : `#${part}`}`;

export const siteOfItem = ({ page }: Pick<PortalItem, "page">): string => siteOf(new URL(page));
