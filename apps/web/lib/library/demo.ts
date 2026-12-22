import type { Web } from "./firecrawl.ts";
import type { Identify } from "./identify.ts";

/**
 * Internet de mentira para la demostración: páginas con la forma de las
 * reales (Unox y True, vistas el 2026-12-22). No sale ningún pedido ni se gasta nada.
 */
const PAGES: ReadonlyArray<{ url: string; title: string; markdown: string }> = [
  {
    url: "https://www.unox.com/en_us/demo/xevc-0711-gplm-ms",
    title: "XEVC-0711-GPLM-MS Combi Oven | Unox",
    markdown:
      "# XEVC-0711-GPLM-MS\n\nCombi oven, 7 trays GN 1/1\n\nWidth750 mm\n\nDepth783 mm\n\nHeight843 mm\n",
  },
  {
    url: "https://www.truemfg.com/product/ts-49-hc/",
    title: "TS-49-HC | True Refrigeration",
    markdown:
      "# TS-49-HC\n\n| Dimensions | Imperial | Metric |\n|---|---|---|\n| Width | 54-1/8 | 1375 |\n| Depth | 29-1/2 | 750 |\n| Height | 78-3/8 | 1991 |\n",
  },
  {
    url: "https://www.example.com/sin-medidas",
    title: "Equipo sin medidas publicadas",
    markdown: "# Equipo\n\nPida la ficha a su vendedor.\n",
  },
];

export const demoWeb: Web = {
  pages: async (site) => PAGES.filter(({ url }) => url.includes(site)),
  search: async () => PAGES.map(({ url, title }) => ({ url, title })),
  read: async (url) => {
    const page = PAGES.find((item) => item.url === url);
    return { title: page?.title ?? null, markdown: page?.markdown ?? "", image: null, url: null };
  },
};

export const demoIdentify: Identify = async () => ({
  what: "silla de madera",
  brand: null,
  model: null,
});
