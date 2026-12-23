import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { findAtSuppliers } from "../../../lib/library/finder";
import { browserSessions, type Serve } from "../../../lib/library/portal/browser";
import { browserWeb } from "../../../lib/library/portal/web";

// Con el navegador de verdad y un sitio de mentira: no sale nada a internet.
const browser = existsSync(process.env.ARQUIAGENT_BROWSER_PATH || chromium.executablePath());

const asked: string[] = [];
const site: Serve = ({ url }) => {
  asked.push(url.href);
  const xml = (inside: string) => ({
    type: "application/xml",
    body: `<?xml version="1.0"?>${inside}`,
  });
  const html = (title: string, body: string) => ({
    body: `<html><head><title>${title}</title></head><body>${body}</body></html>`,
  });
  switch (url.pathname) {
    case "/robots.txt":
      return {
        type: "text/plain",
        body: "User-agent: *\nDisallow: /reservado/\nSitemap: https://example.com/mapa.xml\nSitemap: https://ladron.test/mapa.xml",
      };
    case "/mapa.xml":
      return xml(
        "<sitemapindex><sitemap><loc>https://example.com/blog.xml</loc></sitemap><sitemap><loc>https://example.com/products.xml</loc></sitemap></sitemapindex>",
      );
    case "/products.xml":
      return xml(
        ["/products/combi-oven-x10", "/reservado/combi-oven-x99", "/products/fryer-f2"]
          .map((path) => `<url><loc>https://example.com${path}</loc></url>`)
          .join("")
          .replace(
            /^(.*)$/s,
            "<urlset>$1<url><loc>https://ladron.test/combi-oven</loc></url></urlset>",
          ),
      );
    case "/products/combi-oven-x10":
      return html(
        "Combi oven X10",
        "<h1>Combi oven X10</h1><p>Dimensions (W x D x H): 750 x 783 x 1010 mm</p>",
      );
    case "/":
      return html("Marca", '<a href="/products/fryer-f2">Fryer F2</a>');
    default:
      return { status: 404, body: "no" };
  }
};
const web = browserWeb({ fallback: null, open: browserSessions({ serve: site }) });

describe.skipIf(!browser)("buscar con el navegador propio", { timeout: 40_000 }, () => {
  it("encuentra el equipo en el sitio del proveedor y lee su ficha", async () => {
    const found = await findAtSuppliers(
      "horno combi",
      [{ site: "example.com", name: "Marca" }],
      web,
    );
    expect(found.suppliers).toMatchObject([{ state: "ok", found: 1 }]);
    expect(found.candidates[0]).toMatchObject({
      url: "https://example.com/products/combi-oven-x10",
      state: "read",
      dims: { w: 750, d: 783, h: 1010 },
    });
    // Ni lo que el sitio reserva ni otro sitio.
    expect(asked.some((url) => /reservado|ladron/.test(url))).toBe(false);
  });

  it("lo reservado no se lee, y para buscar en toda la web dice que falta conectar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(web.read("https://example.com/reservado/a")).rejects.toMatchObject({
      reason: "failed",
    });
    await expect(web.search("horno")).rejects.toMatchObject({ reason: "not_connected" });
  });
});
