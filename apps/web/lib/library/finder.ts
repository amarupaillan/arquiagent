import { type Web, WebError, type WebResult } from "./firecrawl.ts";
import { type Kind, kindOf } from "./kinds.ts";
import { readPage, titleOf } from "./page.ts";
import type { Seen } from "./identify.ts";
import { isNever, publicUrl, siteOf } from "./sites.ts";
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
  };
}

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
      return [blocked(url, title, known ?? kindOf(title) ?? OTHER)];
    })
    .slice(0, MAX_WEB);
  const readable = options.filter((item) => allowed.has(item.site)).slice(0, MAX_READ);
  const candidates = await Promise.all(
    options.map((item) => (readable.includes(item) ? tryCandidate(item, web) : item)),
  );
  const rank = (item: Candidate): number =>
    item.state === "read" ? (item.file ? 0 : 1) + (item.dims ? 0 : 1) : 3;
  return { candidates: candidates.sort((a, b) => rank(a) - rank(b)), internet: "ok" };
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
const tryCandidate = (item: Candidate, web: Web): Promise<Candidate> =>
  readCandidate(item, web).catch((error: unknown) => {
    if (error instanceof WebError) return { ...item, state: "failed" };
    throw error;
  });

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
    return { ...item, ...read, attribution: read.brand ?? item.site, state: "read" };
  } catch (error) {
    if (!(error instanceof WebError) || error.reason === "limit") throw error;
    return { ...item, state: "failed" };
  }
}
