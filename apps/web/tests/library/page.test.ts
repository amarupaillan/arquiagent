import { describe, expect, it } from "vitest";

import { readPage } from "../../lib/library/page";
import { isNever, publicUrl, siteOf } from "../../lib/library/sites";

const read = (url: string, title: string, markdown: string, image: string | null = null) =>
  readPage(new URL(url), { title, markdown, image, url: null }, "");

describe("página de un producto", () => {
  it("lee nombre, marca, modelo, medidas, foto y archivo", () => {
    const page = read(
      "https://www.unox.com/en/xevc",
      "XEVC-0711-GPLM-MS Combi Oven | Unox",
      [
        "Width750 mm\n\nDepth783 mm\n\nHeight843 mm",
        "DOWNLOAD 2D [Download](https://partnerhub.unox.com/a/XEVC-I2D-01.dwg)",
        "DOWNLOAD 3D [Download](https://partnerhub.unox.com/a/XEVC-I3D-01.dwg)",
        "[Terms of use](https://www.unox.com/terms)",
      ].join("\n\n"),
      "/img/oven.jpg",
    );
    expect(page).toMatchObject({
      title: "XEVC-0711-GPLM-MS Combi Oven",
      brand: "Unox",
      model: "XEVC-0711-GPLM-MS",
      dims: { w: 750, d: 783, h: 843 },
      photo: "https://www.unox.com/img/oven.jpg",
      file: { format: "dwg", url: "https://partnerhub.unox.com/a/XEVC-I3D-01.dwg" },
      ready: false,
      licenseUrl: "https://www.unox.com/terms",
    });
  });

  it("prefiere el archivo que se puede mostrar y no toma uno de otro sitio", () => {
    const links =
      "[3D](https://cdn.otro.com/a.glb) [Revit 3D](https://marca.com/a.rfa) [3D](https://marca.com/a.glb)";
    expect(read("https://marca.com/x", "Silla", links)).toMatchObject({
      file: { url: "https://marca.com/a.glb", format: "glb" },
      ready: true,
    });
    expect(
      read("https://marca.com/x", "Silla", "[3D](https://cdn.otro.com/a.glb)").file,
    ).toBeNull();
    expect(
      read("https://marca.com/x", "Silla", "[Manual](https://marca.com/a.zip)").file,
    ).toBeNull();
  });

  it("no inventa la marca ni el modelo", () => {
    expect(read("https://tiendacocina.cl/p", "Horno TiendaCocina", "")).toMatchObject({
      brand: null,
      model: null,
      dims: null,
      photo: null,
    });
    expect(read("https://tienda.cl/p", "Horno", "Marca: Rational\n").brand).toBe("Rational");
  });

  it("un título o un texto con miles de espacios no la congela", () => {
    const gap = " ".repeat(150_000);
    const start = Date.now();
    read("https://marca.com/x", `Silla${gap}x`, `a${"\n\u00a0".repeat(90_000)}Marca`);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("una dirección mal escrita en la página no la bota", () => {
    expect(read("https://marca.com/x", "Silla", "[3D](https://marca.com/%E0%A4%A.glb)").title).toBe(
      "Silla",
    );
  });
});

describe("sitios", () => {
  it("solo direcciones públicas por https", () => {
    for (const bad of [
      "ftp://a.com",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://0x7f.1/x",
      "https://[::1]/x",
      "https://a.com:8443/x",
      "https://u:p@a.com/x",
      "https://api.internal/x",
      "javascript:alert(1)",
      "no",
    ]) {
      expect(publicUrl(bad), bad).toBeNull();
    }
    expect(publicUrl("http://a.com/x#y")?.href).toBe("https://a.com/x");
  });

  it("agrupa por sitio, salvo donde cada subdominio es de otro", () => {
    const site = (url: string) => siteOf(new URL(url));
    expect(site("https://partnerhub.unox.com/a")).toBe("unox.com");
    expect(site("https://www.marca.com.ar/a")).toBe("marca.com.ar");
    expect(site("https://www.tienda.cl/a")).toBe("tienda.cl");
    expect(site("https://uno.myshopify.com/a")).toBe("uno.myshopify.com");
    expect(isNever(new URL("https://www.cgtrader.com/a"))).toBe(true);
    expect(isNever(new URL("https://www.unox.com/a"))).toBe(false);
  });
});
