import { type Web, WebError, type WebResult } from "../firecrawl.ts";
import { plain } from "../kinds.ts";
import { publicUrl, siteOf } from "../sites.ts";
import { browserSessions, type OpenSession, PortalError, type Session } from "./browser.ts";
import { readRobots } from "./robots.ts";

const PAGES = 100;
/** Índices que se leen de un sitio, a lo más: una marca grande tiene uno por idioma. */
const MAX_MAPS = 4;
const MAX_LINKS = 20_000;
/** Cada uno es un navegador abierto. */
const AT_ONCE = 3;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * El buscador con navegador propio, en vez de un servicio pagado. Busca y lee dentro de los sitios de
 * la lista, sin cuentas ni claves, y respeta su robots.txt. No sirve para buscar en toda la web: los
 * buscadores no permiten que un programa los use así, y eso lo hace `fallback` si está conectado.
 */
export function browserWeb({
  fallback,
  env = process.env,
  open = browserSessions({ env }),
}: {
  fallback: Web | null;
  env?: Env;
  open?: OpenSession;
}): Web {
  const visit = async <T>(site: string, act: (session: Session) => Promise<T>): Promise<T> => {
    await turn();
    let session: Session | null = null;
    try {
      session = await open({ site, account: null });
      return await act(session);
    } catch (error) {
      if (error instanceof WebError) throw error;
      const why = error instanceof PortalError ? error.reason : "desconocido";
      console.error(JSON.stringify({ event: "library_browser_failed", why }));
      throw new WebError("failed");
    } finally {
      await session?.close();
      free();
    }
  };
  return {
    search(query) {
      if (!fallback) return Promise.reject(new WebError("not_connected"));
      return fallback.search(query);
    },
    pages: (site, words) =>
      visit(site, async (session) => {
        const home = new URL(`https://${site}/`);
        const robots = await session.text(new URL("/robots.txt", home));
        const allowed = readRobots(robots);
        const found = new Map<string, WebResult>();
        const add = (raw: string, title: string): void => {
          const url = publicUrl(raw);
          if (!url || siteOf(url) !== site || found.has(url.href) || !allowed(url)) return;
          if (found.size < MAX_LINKS) found.set(url.href, { url: url.href, title });
        };
        for (const url of await mapped(session, home, robots)) add(url, "");
        if (allowed(home)) {
          // Los enlaces de la portada traen nombre, y hay sitios sin índice.
          const { links } = await session.open(home).catch(() => ({ links: [] }));
          for (const { url, title } of links) {
            if (title) found.delete(url);
            add(url, title);
          }
        }
        return ranked([...found.values()], words);
      }),
    read(raw) {
      const url = publicUrl(raw);
      if (!url) return Promise.reject(new WebError("failed"));
      return visit(siteOf(url), async (session) => {
        const allowed = readRobots(await session.text(new URL("/robots.txt", url)));
        if (!allowed(url)) throw new WebError("failed");
        return (await session.open(url)).page;
      });
    },
  };
}

/** Las direcciones que el sitio publica en sus índices (sitemap). */
async function mapped(session: Session, home: URL, robots: string | null): Promise<string[]> {
  const named = [...(robots ?? "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map(
    ([, at]) => at ?? "",
  );
  const queue = named.length > 0 ? named : [new URL("/sitemap.xml", home).href];
  const out: string[] = [];
  for (let read = 0; read < MAX_MAPS && queue.length > 0 && out.length < MAX_LINKS; read++) {
    // Primero el de productos, si el sitio los separa.
    queue.sort((a, b) => Number(/produc/i.test(b)) - Number(/produc/i.test(a)));
    const url = publicUrl(queue.shift() ?? "");
    if (!url || siteOf(url) !== siteOf(home) || url.pathname.endsWith(".gz")) continue;
    const text = await session.text(url).catch(() => null);
    if (!text) continue;
    const places = [...text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map(([, at]) =>
      (at ?? "").replaceAll("&amp;", "&"),
    );
    (/<sitemapindex/i.test(text) ? queue : out).push(...places.slice(0, MAX_LINKS));
  }
  return out;
}

/** Las que hablan de lo pedido, primero las que dicen más de sus palabras. */
function ranked(pages: readonly WebResult[], words: string): WebResult[] {
  const wanted = plain(words)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1);
  return pages
    .map((page) => {
      const said = plain(`${decoded(page.url)} ${page.title}`);
      return { page, points: wanted.filter((word) => said.includes(word)).length };
    })
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, PAGES)
    .map(({ page }) => page);
}
const decoded = (url: string): string => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
};

let going = 0;
const waiting: Array<() => void> = [];
async function turn(): Promise<void> {
  if (going >= AT_ONCE) await new Promise<void>((done) => waiting.push(done));
  else going += 1;
}
/** El lugar pasa directo al siguiente. */
function free(): void {
  const next = waiting.shift();
  if (next) next();
  else going -= 1;
}
