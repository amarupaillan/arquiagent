import { type Web, WebError, type WebResult } from "./firecrawl.ts";
import { type Kind, kindOf } from "./kinds.ts";
import { readPage, titleOf } from "./page.ts";
import type { Seen } from "./identify.ts";
import { isNever, publicUrl, siteOf } from "./sites.ts";
import { brandOfSite, inSpanish, pagesOf, type Supplier, wantedOf } from "./suppliers.ts";
import type { Candidate } from "./types.ts";

export interface FinderDeps {
  /** null: falta la clave de Firecrawl. */
  web: Web | null;
  haven: (kind: Kind) => Promise<Candidate[]>;
  /** Sitios que la organización permitió abrir (D20). */
  allowed: ReadonlySet<string>;
}

export interface Found {
  candidates: Candidate[];
  /** Cómo le fue a cada fuente, para decirlo en pantalla. */
  internet: "ok" | "not_connected" | "limit" | "failed";
  polyhaven: "ok" | "failed";
  /** Cómo le fue a cada proveedor, si se buscó en sus sitios. */
  suppliers: SupplierResult[];
}

export interface SupplierResult extends Supplier {
  /** `nothing`: se buscó y no tiene. Los demás no se alcanzaron a buscar. */
  state: "ok" | "nothing" | "limit" | "failed";
  /** Cuántas opciones son suyas. */
  found: number;
}

const MAX_WEB = 8;
/** Cada página leída cuesta: con estas basta para elegir. Las demás se leen si las piden. */
const MAX_READ = 4;

/** Un manual no es la ficha, y leerlo sale caro. */
export const isPdf = (url: URL): boolean => /\.pdf$/i.test(url.pathname);

const OTHER: Kind = { category: "equipo", family: "equipment", mount: "floor", haven: null };

export const queryOf = (seen: Seen): string =>
  [seen.what, seen.brand, seen.model].filter(Boolean).join(" ");

/** Busca un producto en Poly Haven y en internet. No guarda nada. */
export async function findProducts(query: string, deps: FinderDeps): Promise<Found> {
  const known = kindOf(query);
  const [haven, web] = await Promise.all([
    known === null
      ? { candidates: [], ok: true }
      : deps.haven(known).then(
          (candidates) => ({ candidates, ok: true }),
          (error: unknown) => {
            const name = error instanceof Error ? error.name : "desconocido";
            console.error(JSON.stringify({ event: "polyhaven_failed", name }));
            return { candidates: [], ok: false };
          },
        ),
    onTheWeb(query, known, deps),
  ]);
  return {
    // El producto pedido va antes que un mueble parecido.
    candidates: [...web.candidates, ...haven.candidates],
    internet: web.internet,
    polyhaven: haven.ok ? "ok" : "failed",
    suppliers: [],
  };
}

/** Opciones de una búsqueda en proveedores: más no se alcanzan a mirar. */
const MAX_OPTIONS = 40;
const MAX_EACH = 12;
/** Páginas que se abren por proveedor, según cuántos son. Las demás se abren si las piden. */
const readEach = (suppliers: number): number => (suppliers <= 4 ? 2 : 1);

/** Busca lo pedido en el sitio de cada proveedor, y dice cuáles no lo tienen. */
export async function findAtSuppliers(
  query: string,
  suppliers: readonly Supplier[],
  web: Web | null,
): Promise<Found> {
  if (!web) {
    return { candidates: [], internet: "not_connected", polyhaven: "ok", suppliers: [] };
  }
  const { tries, kind } = wantedOf(query);
  let limited = false;
  const open = async (item: Candidate): Promise<Candidate> => {
    const { candidate, limit } = await tryCandidate(item, web);
    limited ||= limit;
    return candidate;
  };
  const each = Math.min(MAX_EACH, Math.max(1, Math.floor(MAX_OPTIONS / suppliers.length)));
  const results = await Promise.all(
    suppliers.map(
      async (supplier): Promise<{ supplier: SupplierResult; candidates: Candidate[] }> => {
        try {
          let pages: ReturnType<typeof pagesOf> = [];
          for (const { words, must } of inSpanish(supplier.site) ? [...tries].reverse() : tries) {
            const all = await web.pages(supplier.site, words);
            pages = pagesOf(supplier.site, all, must, each);
            // Un código que no está se busca por su tipo. Un sitio que contestó otra cosa no lo tiene.
            if (pages.length > 0 || (all.length > 0 && !/\d/.test(words))) break;
          }
          const first = readEach(suppliers.length);
          const opened = await Promise.all(
            pages.map(async ({ url, title, product }, i) => {
              const item: Candidate = { ...blocked(url, title, kind), state: "found" };
              return { product, item: i < first ? await open(item) : item };
            }),
          );
          // Un artículo o una portada solo sirve si trae las medidas de un equipo.
          const candidates = opened.flatMap(({ product, item }) =>
            product || item.dims !== null ? [item] : [],
          );
          const missed = opened.some(({ item }, i) => i < first && item.state !== "read");
          const state =
            candidates.length > 0 ? "ok" : missed ? (limited ? "limit" : "failed") : "nothing";
          return { supplier: { ...supplier, state, found: candidates.length }, candidates };
        } catch (error) {
          if (!(error instanceof WebError)) throw error;
          const state = error.reason === "limit" ? "limit" : "failed";
          return { supplier: { ...supplier, state, found: 0 }, candidates: [] };
        }
      },
    ),
  );
  const states = results.map((item) => item.supplier.state);
  return {
    candidates: results.flatMap((item) => item.candidates).sort((a, b) => rank(a) - rank(b)),
    // El tope se dice aunque haya opciones: faltó buscar o abrir algo.
    internet:
      limited || states.includes("limit")
        ? "limit"
        : states.length > 0 && states.every((state) => state === "failed")
          ? "failed"
          : "ok",
    polyhaven: "ok",
    suppliers: results.map((item) => item.supplier),
  };
}

/** Primero lo que ya se puede guardar. */
const rank = (item: Candidate): number =>
  item.state === "read" ? (item.file ? 0 : 1) + (item.dims ? 0 : 1) : 3;

async function onTheWeb(
  query: string,
  known: Kind | null,
  { web, allowed }: FinderDeps,
): Promise<Pick<Found, "candidates" | "internet">> {
  if (!web) return { candidates: [], internet: "not_connected" };
  let results: WebResult[];
  try {
    results = await web.search(`${query} ficha técnica medidas 3D`);
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    return { candidates: [], internet: error.reason };
  }
  const seen = new Set<string>();
  const options = results
    .flatMap(({ url: raw, title }) => {
      const url = publicUrl(raw);
      if (!url || isNever(url) || seen.has(url.href) || isPdf(url)) return [];
      seen.add(url.href);
      const item = blocked(url, title, known ?? kindOf(title) ?? OTHER);
      return [allowed.has(item.site) ? { ...item, state: "found" as const } : item];
    })
    .slice(0, MAX_WEB);
  const readable = options.filter((item) => item.state === "found").slice(0, MAX_READ);
  let limited = false;
  const candidates = await Promise.all(
    options.map(async (item) => {
      if (!readable.includes(item)) return item;
      const { candidate, limit } = await tryCandidate(item, web);
      limited ||= limit;
      return candidate;
    }),
  );
  return {
    candidates: candidates.sort((a, b) => rank(a) - rank(b)),
    internet: limited ? "limit" : "ok",
  };
}

/** Un resultado que todavía no se abre: solo se sabe su dirección y su título. */
function blocked(url: URL, title: string, kind: Kind): Candidate {
  return {
    origin: "web",
    url: url.href,
    site: siteOf(url),
    title: titleOf(title || url.hostname),
    brand: null,
    model: null,
    family: kind.family,
    category: kind.category,
    mount: kind.mount,
    state: "blocked",
    dims: null,
    dimsSource: null,
    dimsUnclear: false,
    photo: null,
    file: null,
    ready: false,
    license: "manufacturer",
    licenseUrl: null,
    attribution: null,
    saved: null,
  };
}

/** Si una página falla, las demás opciones siguen sirviendo. */
const tryCandidate = (
  item: Candidate,
  web: Web,
): Promise<{ candidate: Candidate; limit: boolean }> =>
  readCandidate(item, web).then(
    (candidate) => ({ candidate, limit: false }),
    (error: unknown) => {
      if (!(error instanceof WebError)) throw error;
      // Con el tope usado la página no falló: se puede abrir mañana.
      return { candidate: item, limit: true };
    },
  );

/**
 * Abre la página de una opción y completa lo que dice. Quien llama ya revisó que el sitio se permite.
 * Lanza `WebError` si no se alcanzó a leer por el tope del día.
 */
export async function readCandidate(item: Candidate, web: Web): Promise<Candidate> {
  try {
    const page = await web.read(item.url);
    const end = page.url === null ? null : publicUrl(page.url);
    // Terminó en otro sitio, que nadie permitió.
    if (page.url !== null && (!end || siteOf(end) !== item.site)) throw new WebError("failed");
    const read = readPage(new URL(item.url), page, item.title);
    const brand = read.brand ?? brandOfSite(item.site);
    return { ...item, ...read, brand, attribution: brand ?? item.site, state: "read" };
  } catch (error) {
    if (!(error instanceof WebError) || error.reason === "limit") throw error;
    return { ...item, state: "failed" };
  }
}
