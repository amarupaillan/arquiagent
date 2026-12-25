import { kindOf } from "../kinds.ts";
import { readPage, titleOf } from "../page.ts";
import { isNever, publicUrl, siteOf } from "../sites.ts";
import { brandOfSite, isProductPath } from "../suppliers.ts";
import type { Candidate } from "../types.ts";
import { PortalError, type Session } from "./browser.ts";
import { type Need, readNeeds } from "./needs.ts";

/** Un equipo que trajo el recorrido. No está en la librería hasta que una persona lo guarda. */
export interface Brought extends Candidate {
  needs: Need[];
  /** Cuándo se leyó. */
  seenAt: string;
}
export interface Pending {
  url: string;
  title: string;
}
/** Todo lo que hace falta para seguir donde quedó. */
export interface Trail {
  /** Fichas por abrir, y las páginas donde puede haber más. */
  products: Pending[];
  lists: Pending[];
  seen: string[];
  items: Brought[];
  opened: number;
  failed: number;
}
export const newTrail = (start: URL): Trail => ({
  products: [],
  lists: [{ url: start.href, title: "" }],
  seen: [keyOf(start)],
  items: [],
  opened: 0,
  failed: 0,
});

/** Un catálogo enorme no cabe en la memoria ni en la paciencia de nadie. */
const MAX_PENDING = 1500;
/** Enlaces que hacen algo en vez de mostrar algo. */
const ACTS =
  /log-?out|sign-?out|log-?off|cerrar-?sesion|unsubscribe|^(?:salir|(?:mi-|my-)?(?:cart|carro|carrito|basket)|checkout|comprar|orders?|pedidos?|wishlist|password|clave)(?:\.[a-z]+)?$|^(?:delete|remove|eliminar|add-?to)(?:[-_.]|$)/i;
/** Palabra por palabra: un "carro bandejero" y una "autoclave" son equipos. */
const acts = (url: URL): boolean =>
  `${url.pathname}${url.search}`.split(/[/?&=]/).some((part) => ACTS.test(part));
const FILE =
  /\.(?:pdf|zip|dwg|dxf|rfa|step|stp|skp|fbx|glb|jpe?g|png|webp|gif|svg|mp4|xlsx?|docx?|csv|xml|json)$/i;
const NOISE = /^(?:utm_|gclid|fbclid|session|sid$)/i;

/** La misma página con otro rastreo de publicidad es la misma página. */
export function keyOf(url: URL): string {
  const params = [...url.searchParams].filter(([name]) => !NOISE.test(name)).sort();
  return `${url.hostname}${url.pathname.replace(/\/$/, "").toLowerCase()}?${new URLSearchParams(params)}`;
}

/**
 * Abre páginas hasta juntar `limit` equipos. Va de a una y con pausas. `save` anota cada paso, así un
 * corte pierde a lo más una página.
 */
export async function crawl({
  session,
  site,
  trail,
  limit,
  maxPages,
  allowed,
  save,
  pause,
  signal,
  now = () => new Date(),
}: {
  session: Session;
  site: string;
  trail: Trail;
  limit: number;
  maxPages: number;
  /** Lo que el sitio pide no recorrer. Falla si el sitio no contesta. */
  allowed: (url: URL) => Promise<boolean>;
  save: (trail: Trail) => Promise<void>;
  pause: () => Promise<void>;
  signal: AbortSignal;
  now?: () => Date;
}): Promise<"complete" | "limit"> {
  const seen = new Set(trail.seen);
  const from = trail.items.length;
  let pages = 0;
  let inRow = 0;
  while (trail.items.length - from < limit && pages < maxPages) {
    signal.throwIfAborted();
    const product = trail.products[0];
    const next = product ?? trail.lists[0];
    if (!next) return "complete";
    const url = publicUrl(next.url);
    const done = (): void => void (product ? trail.products : trail.lists).shift();
    if (!url || siteOf(url) !== site) {
      done();
      continue;
    }
    try {
      if (!(await allowed(url))) {
        done();
        continue;
      }
      if (pages > 0) await pause();
      signal.throwIfAborted();
      pages += 1;
      const { page, links } = await session.open(url);
      const end = page.url === null ? url : publicUrl(page.url);
      if (!end || siteOf(end) !== site) throw new PortalError("failed");
      inRow = 0;
      for (const link of links) follow(link, { site, seen, trail });
      const item = itemOf(url, site, page, next.title, product !== undefined, now());
      if (item && !trail.items.some((other) => sameItem(other, item))) trail.items.push(item);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof PortalError) || error.reason !== "failed") throw error;
      trail.failed += 1;
      inRow += 1;
      // Muchas seguidas: el sitio se cayó o no quiere. No se insiste, y esta página queda para después.
      if (inRow >= 4) throw error;
    }
    done();
    trail.opened += 1;
    trail.seen = [...seen];
    await save(trail);
  }
  return trail.products.length + trail.lists.length === 0 ? "complete" : "limit";
}

function follow(
  link: { url: string; title: string },
  { site, seen, trail }: { site: string; seen: Set<string>; trail: Trail },
): void {
  const url = publicUrl(link.url);
  if (!url || isNever(url) || siteOf(url) !== site) return;
  const key = keyOf(url);
  if (seen.has(key) || FILE.test(url.pathname) || acts(url)) return;
  const what = isProductPath(url);
  if (what === null || trail.products.length + trail.lists.length >= MAX_PENDING) return;
  seen.add(key);
  (what ? trail.products : trail.lists).push({ url: url.href, title: link.title });
}

function itemOf(
  url: URL,
  site: string,
  page: Parameters<typeof readPage>[1],
  linkTitle: string,
  expected: boolean,
  at: Date,
): Brought | null {
  const read = readPage(url, page, linkTitle || url.hostname);
  // Una portada también trae títulos: para ser una ficha tiene que decir medidas, o tener un código.
  if (read.dims === null && !(expected && read.model !== null)) return null;
  const kind = kindOf(`${read.title} ${linkTitle}`) ?? kindOf(url.pathname.replace(/[-_/]+/g, " "));
  const brand = read.brand ?? brandOfSite(site);
  return {
    origin: "web",
    url: url.href,
    site,
    ...read,
    title: read.title || titleOf(linkTitle),
    brand,
    family: kind?.family ?? "equipment",
    category: kind?.category ?? "equipo",
    mount: kind?.mount ?? "floor",
    state: "read",
    license: "manufacturer",
    attribution: brand ?? site,
    saved: null,
    needs: readNeeds(page.markdown),
    seenAt: at.toISOString(),
  };
}

/** El mismo equipo en otro idioma o en otra sección. */
const sameItem = (a: Brought, b: Brought): boolean =>
  a.url === b.url ||
  (a.model !== null && a.model === b.model && JSON.stringify(a.dims) === JSON.stringify(b.dims));
