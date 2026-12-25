import { GOAL } from "../../goal.ts";
import { kindOf, plain } from "../../kinds.ts";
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

/** Salidas, compras y la cuenta. Ni se abren ni hace falta contarlo. */
const LEAVES =
  /\b(?:log ?(?:out|off)|sign ?(?:out|off)|abmelden|cerrar sesion|salir|delete|remove|borrar|eliminar|unsubscribe|checkout|orders?|pedidos?|bestell\w*|compra(?:r|s)?|buy|quotes?|cotiza\w*|perfil|accounts?|cuenta|settings|passwords?|contrasenas?|clave|privacy|privacidad|cookies?|imprint|legal|careers?|webinars?)\b/;
/** Lo mismo, salvo que nombre un equipo: "Contact grill", "Utility cart", "Basket dishwasher". */
const UNLESS_NAMED = /\b(?:cart|basket|contact\w*|profile|news|events?|training)\b/;
/** Verbos que cambian algo, digan lo que digan al lado. */
const ACTS =
  /\b(?:aceptar|accept|agree|agregar|anadir|add to|activar|activate|desactivar|deactivate|enable|disable|aplicar|aprobar|approve|asignar|assign|autorizar|authori[sz]e|cancelar|cancel|confirmar|confirm|desconectar|disconnect|crear|create|dar de|enviar|envie|send|submit|firmar|guardar|invitar|invite|pagar|publicar|publish|rechazar|reject|registrar(?:se)?|renovar|renew|request|reservar|solicitar|reset|restablecer|compartir|subir|upload|suscribir(?:se)?|subscribe|transferir|actualizar|validar|favoritos?|favou?rites?|wish ?list)\b/;
/** Manejar un equipo a distancia o pagar: tampoco importa qué equipo nombre. */
const RUNS =
  /\b(?:(?:turn|switch|power|shut) ?(?:on|off|down)|restart|reboot|stop|(?:un)?lock|preheat|pay|paga|abonar?|apagar?|encender|enciende|prender|prende|detener|deten|reiniciar?|(?:des)?bloquear?|precalentar?|(?:open|abrir|abre) (?:the |la )?(?:door|puerta)|loschen|speichern|(?:be)?zahlen|starten|stoppen|(?:aus|ein)schalten|aktualisieren|registrieren|bestatigen|(?:ent)?sperren|neu ?starten|senden|buchen|kundigen|supprimer|payer|envoyer|eteindre|excluir|salvar|desligar|spegnere|spegni)\b/;
/** Al empezar, un verbo es una orden: "Connect", pero no "iCombi Pro Connect". */
const ORDERS =
  /^(?:add|apply|begin|book|call|change|connect|edit|execute|finish|follow|get|join|launch|like|marcar|modify|run|schedule|set (?:the|to|temperature|timer|program)|trigger|mark|pay|register|reserve|save|seguir|share|sign|start|transfer (?:to|my|account)|update|upgrade|validate)\b|^[a-z]{2,}(?:ar|ir)(?:se)?\b/;
/** "Ver más", junto a lo que se pidió. */
const READS =
  /^(?:ver|view|see|show|open|abrir|consultar|mostrar|detalles?|details?|mas|more|info|informacion|information|leer|read|ficha|mehr|ansehen|anzeigen)\b/;
const FETCHES = /^(?:descargar|bajar|download|herunterladen)\b/;
/**
 * Un verbo solo en la dirección ("/horno-hx-10/register", "?action=update") o al final del texto ("iCombi
 * Pro update"). "Connect" y "Transfer" van aparte: también terminan nombres, como "iCombi Pro Connect".
 */
const VERB =
  /^(?:activate|add|apply|approve|book|cancel|change|command|confirm|delete|disable|edit|enable|execute|finish|follow|join|like|modify|off|on|pay|publish|register|registration|remove|renew|request|reserve|reset|run|save|send|set|share|sign|start|submit|toggle|trigger|update|upgrade|upload|validate|acepta|actualiza|aprueba|borra|cambia|cambiar|cancela|comparte|conecta|confirma|crea|edita|editar|elimina|envia|firma|guarda|inicia|iniciar|modifica|modificar|pago|registra|registro|renueva|reserva|seguir|sigue|solicita|sube|transfiere|valida)$/;
const VERB_IN_ADDRESS = /^(?:connect|transfer|[a-z]{2,}(?:ar|ir)(?:se)?)$/;
/** Verbos que, al empezar, no bastan: "Set de bandejas". */
const NOT_FIRST = /^(?:on|off|set)$/;
const SETS =
  /\bset (?:.* )?to\b|^set (?:the|temp\w*|timer?|program\w*|mode|power|status|state)\b|\binstall\b/;
/** Las otras páginas de una lista. */
const PAGES = /^(?:\d{1,3}|(?:pagina|page) \d{1,3}|siguiente|proxima|next(?: page)?)$/;
const PAGED = /[?&/](?:page|pagina|p|pg|start|offset)[=/]\d+/i;
/** Cómo se llaman las secciones de un catálogo de cocina. */
const RANGES =
  /\b(?:coccion|cooking|frio|refrigera\w+|cooling|lavado|warewashing|dishwashing|preparacion|preparation|extraccion|ventilation|panaderia|bakery|cafeteria|coffee|autoservicio|buffet|accesorios|accessories|tables?|sinks?|trolleys?|carts?|hoods?|kettles?|griddles?|slicers?|mixers?|blenders?|peelers?|grinders?|dispensers?|filters?|shelving|cabinets?|supresion|suppression|muebles?|series|serie|range|gama)\b/;
/** Van en un nombre y también en cualquier botón: "Next step", "Renew the Pro plan". */
const COMMON =
  /^(?:the|one|next|pro|plus|medium|super|gas|air|top|green|clean|nuova|linea|mind|maps|classic|quiet|commercial|professional|advance|premium|premiums|sistema|elements|legacy)$/;
/** Marcas, tipos y líneas ("iCombi", "KVI") de los 120 más usados: así se llaman los equipos. */
const KNOWN_NAMES = new Set(
  GOAL.flatMap(({ brand, type, model }) => [
    ...plain(brand).split(" "),
    plain(type).split(" ")[0] ?? "",
    ...(plain(model).match(/\b[a-z]{3,}\b/g) ?? []),
  ]).filter((word) => word.length > 2 && !COMMON.test(word)),
);
/** Un código que no mezcla letras y números: "UC-M", "4822". */
const CODE = /\b[A-Z]{2,}-[A-Z]+\b|\b\d{4,}\b/;

const startsWithVerb = (words: string): boolean => {
  const [first = ""] = words.split(" ");
  return VERB.test(first) && !NOT_FIRST.test(first);
};
const isOrder = (words: string): boolean =>
  ORDERS.test(words) && !READS.test(words) && !FETCHES.test(words);

/** Si el texto de un enlace manda hacer algo. Después de ":" o de un guion también: "HX-10: apagar". */
function acts(raw: string): boolean {
  const text = plain(raw);
  if (ACTS.test(text) || RUNS.test(text) || isOrder(text)) return true;
  if (SETS.test(text) || startsWithVerb(text)) return true;
  if (VERB.test(text.split(" ").at(-1) ?? "")) return true;
  return raw
    .split(/[:;,|·•>»→()[\]]|\s[-–—]+\s/)
    .slice(1)
    .map(plain)
    .some((part) => isOrder(part) || VERB.test(part) || /^(?:connect|transfer)$/.test(part));
}

/** Si la dirección manda hacer algo, diga lo que diga el texto. Mira cada tramo entero. */
export function actsByAddress(url: URL): boolean {
  const address = plain(`${decoded(url)} ${clear(url.hash)}`);
  if (ACTS.test(address) || RUNS.test(address)) return true;
  const isVerb = (part: string): boolean => {
    const words = plain(part.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\.[a-z]{2,5}$/i, ""));
    const said = words.replace(/^do (?=.)/, "");
    if (VERB.test(said) || VERB_IN_ADDRESS.test(said)) return true;
    return startsWithVerb(said) || SETS.test(said);
  };
  const { pathname, hash } = url;
  // En una consulta, "start=20" es la página de una lista. "register=1", no.
  const isPage = (name: string, value: string): boolean =>
    /^\d+$/.test(value) && /^(?:start|offset|page|pagina|pg?)$/i.test(name);
  const asked = [...url.searchParams].some(
    ([name, value]) =>
      clear(value).split(/[/ ]/).some(isVerb) || (!isPage(name, value) && isVerb(clear(name))),
  );
  return (
    asked ||
    clear(`${pathname}/${hash}`)
      .split(/[/;=&?#]/)
      .some(isVerb)
  );
}

/**
 * Qué se hace con un enlace del portal. Se abre solo lo que dice ser catálogo, equipo o descarga: una
 * dirección que solo se mira igual puede pagar, firmar o borrar con la cuenta de la empresa. `skip` se le
 * cuenta a la persona; `quiet` es salir, comprar o la cuenta.
 */
export function linkUse(
  { text: raw }: Pick<PageLink, "text">,
  url: URL,
  /** Está al lado de lo que se busca. */
  near = false,
): "open" | "skip" | "quiet" {
  const text = plain(raw);
  const address = plain(decoded(url));
  const names = (words: string): boolean =>
    kindOf(words) !== null || SECTION.test(words) || CATALOG.test(words) || RANGES.test(words);
  const named =
    names(text) ||
    modelOf(raw) !== null ||
    CODE.test(raw) ||
    text.split(" ").some((word) => KNOWN_NAMES.has(word));
  const known = isProductPath(url) === true || names(address);
  if (LEAVES.test(`${text} ${address}`)) return named || known ? "skip" : "quiet";
  if (UNLESS_NAMED.test(text) && !named) return "quiet";
  if (/[/](?:cart|basket)(?:[/?]|$)/i.test(url.pathname)) return "quiet";
  if (acts(raw) || actsByAddress(url)) return "skip";
  if (named) return "open";
  if (text === "") return known ? "open" : "skip";
  if (READS.test(text)) return known || near ? "open" : "skip";
  return PAGES.test(text) && PAGED.test(url.href) && known ? "open" : "skip";
}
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
      if (linkUse(link, url, isNear(link.near)) !== "open") continue;
      const score =
        (isWanted(words) ? 12 : isNear(words) || isNear(link.near) ? 8 : 0) +
        (SECTION.test(words) ? 5 : 0) +
        (CATALOG.test(words) ? 3 : 0);
      add(url, score === 0 ? 0 : score - stop.depth * 0.5, stop.depth + 1);
    }
  }
  return { items: [...items.values()].slice(0, maxItems), pages };
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const rank = ({ file }: PortalItem): number => FORMATS.indexOf(file.format);

/** Se repite hasta que no cambie: "%252F" es una barra escrita dos veces. */
function clear(text: string): string {
  let now = text;
  try {
    for (let i = 0; i < 3; i += 1) now = decodeURIComponent(now);
  } catch {
    // Lo que queda ya no está codificado.
  }
  return now;
}
export const decoded = (url: URL): string => clear(`${url.pathname}${url.search}`);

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
  if (acts(link.text) || actsByAddress(url)) return null;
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
