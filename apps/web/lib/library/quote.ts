import { type Web, WebError, type WebResult } from "./firecrawl.ts";
import { plain } from "./kinds.ts";
import { titleOf } from "./page.ts";
import { type Estimate, estimateFrom, isTheProduct, type Offer, readPrice } from "./price.ts";
import { isNever, publicUrl, siteOf } from "./sites.ts";
import { wantedOf } from "./suppliers.ts";

/** Cuánto vale algo, más o menos, con sus fuentes. */
export interface Quote {
  state: "ok" | "nothing" | "not_connected" | "limit" | "failed";
  estimate: Estimate | null;
}

/** Páginas que se abren para leer el precio, si el buscador no lo mostró. Cada una cuesta. */
const MAX_READ = 3;

/**
 * Busca precios de un producto. Solo abre los sitios que la organización permitió (D20): de los demás usa
 * lo que el propio buscador muestra. El precio lo lee el código en la página; la IA no pone ninguno.
 */
export async function quoteFor(
  query: string,
  model: string | null,
  { web, allowed }: { web: Web | null; allowed: ReadonlySet<string> },
): Promise<Quote> {
  if (!web) return { state: "not_connected", estimate: null };
  const { tries } = wantedOf(query);
  const similar = tries.at(-1)?.must;
  const code = model === null ? null : plain(model).replace(/ /g, "");
  const isExact = (text: string): boolean =>
    code !== null && code.length > 2 && plain(text).replace(/ /g, "").includes(code);

  let results: WebResult[];
  try {
    results = await web.search(`${query} precio Chile`);
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    return { state: error.reason, estimate: null };
  }
  const seen = new Set<string>();
  const pages = results.flatMap((result) => {
    const url = publicUrl(result.url);
    if (!url || isNever(url) || seen.has(url.href) || /\.pdf$/i.test(url.pathname)) return [];
    seen.add(url.href);
    const about = `${result.title} ${result.about ?? ""}`;
    const exact = isExact(`${result.title} ${url.pathname}`);
    if (!isTheProduct(result.title) || !(exact || similar?.test(plain(about)))) return [];
    return [{ url, site: siteOf(url), title: titleOf(result.title || url.hostname), about, exact }];
  });

  let limited = false;
  let left = MAX_READ;
  const offers = await Promise.all(
    pages.map(async ({ url, site, title, about, exact }): Promise<Offer[]> => {
      const offer = { url: url.href, site, title, exact };
      const shown = readPrice(about, site);
      if (shown) return [{ ...offer, price: shown }];
      if (!allowed.has(site) || left <= 0) return [];
      left -= 1;
      try {
        const page = await web.read(url.href);
        const end = page.url === null ? url : publicUrl(page.url);
        if (!end || siteOf(end) !== site) return [];
        const price = readPrice(page.markdown, site, title);
        return price ? [{ ...offer, price }] : [];
      } catch (error) {
        if (!(error instanceof WebError)) throw error;
        limited ||= error.reason === "limit";
        return [];
      }
    }),
  );
  // Un sitio con cinco parecidos no pesa más que otro con uno.
  const bySite = new Map<string, Offer>();
  for (const offer of offers.flat()) {
    const other = bySite.get(offer.site);
    if (!other || (offer.exact && !other.exact)) bySite.set(offer.site, offer);
  }
  const estimate = estimateFrom([...bySite.values()]);
  return { state: estimate ? "ok" : limited ? "limit" : "nothing", estimate };
}
