import { describe, expect, it, vi } from "vitest";

import { type Web, WebError, type WebResult } from "../../lib/library/firecrawl";
import { estimateFrom, netPesos, type Offer, readPrice } from "../../lib/library/price";
import { quoteFor } from "../../lib/library/quote";

const read = (text: string, site = "tienda.cl") => {
  const price = readPrice(text, site);
  return price && [price.amount, price.currency, price.vat];
};

describe("leer un precio", () => {
  it("entiende cómo se escriben en Chile y afuera", () => {
    expect(read("Precio $ 8.990.000 + IVA")).toEqual([8990000, "CLP", "excluded"]);
    expect(read("$1.190.000 IVA incluido")).toEqual([1190000, "CLP", "included"]);
    expect(read("Valor neto: $890.000")).toEqual([890000, "CLP", "excluded"]);
    expect(read("CLP 1,250,000")).toEqual([1250000, "CLP", "unknown"]);
    expect(read("US$ 12,345.50", "shop.com")).toEqual([12345.5, "USD", "unknown"]);
    expect(read("1.234,00 € excl. VAT", "shop.de")).toEqual([1234, "EUR", "excluded"]);
    expect(read("$4,999.00 USD", "shop.com")).toEqual([4999, "USD", "unknown"]);
  });

  it("no adivina la moneda, ni toma cuotas, despachos, descuentos o el precio de antes", () => {
    expect(read("$4,999.00", "shop.com")).toBeNull();
    expect(read("12 cuotas de $99.990")).toBeNull();
    expect(read("Despacho $ 25.000")).toBeNull();
    expect(read("$150.000 al mes")).toBeNull();
    expect(read("Potencia 10.800 W, 380 V, modelo 201")).toBeNull();
    expect(read("Antes $2.000.000 Ahora $1.500.000")).toEqual([1500000, "CLP", "unknown"]);
  });

  it("con dos precios distintos no elige; con y sin IVA son el mismo", () => {
    expect(read("$1.000.000 ... $1.700.000")).toBeNull();
    expect(read("$1.000.000 y con impuesto $1.190.000")).toEqual([1000000, "CLP", "excluded"]);
    expect(read("$500.000 Agregar $500.000 IVA incluido")).toEqual([500000, "CLP", "included"]);
  });

  it("deja neto solo lo que se sabe", () => {
    const price = { amount: 1190000, currency: "CLP", quote: "" } as const;
    expect(netPesos({ ...price, vat: "included" })).toBe(1000000);
    expect(netPesos({ ...price, vat: "excluded" })).toBe(1190000);
    expect(netPesos({ ...price, vat: "unknown" })).toBeNull();
    expect(netPesos({ ...price, currency: "USD", vat: "excluded" })).toBeNull();
  });
});

const offer = (amount: number, over: Partial<Offer> = {}, price = {}): Offer => ({
  url: `https://a${amount}.cl/x`,
  site: `a${amount}.cl`,
  title: "Horno",
  exact: false,
  price: { amount, currency: "CLP", vat: "excluded", quote: "", ...price },
  ...over,
});

describe("precio aproximado", () => {
  it("el mismo modelo manda sobre los parecidos", () => {
    const result = estimateFrom([offer(9e6, { exact: true }), offer(1e6), offer(2e6), offer(3e6)]);
    expect(result).toMatchObject({ basis: "model", low: 9e6, typical: 9e6, high: 9e6 });
  });
  it("con parecidos pide al menos tres, y los dice", () => {
    expect(estimateFrom([offer(1e6), offer(2e6)])).toBeNull();
    expect(estimateFrom([offer(1e6), offer(5e6), offer(2e6)])).toMatchObject({
      basis: "similar",
      tax: "net",
      low: 1e6,
      typical: 2e6,
      high: 5e6,
    });
  });
  it("no mezcla monedas ni precios con y sin IVA", () => {
    const exact = { exact: true };
    expect(
      estimateFrom([
        offer(1190000, exact, { vat: "included" }),
        offer(1100000, exact),
        offer(9999999, exact, { vat: "unknown" }),
        offer(700, exact, { currency: "USD" }),
      ]),
    ).toMatchObject({ currency: "CLP", tax: "net", low: 1000000, high: 1100000 });
  });
});

describe("cotizar", () => {
  const results: WebResult[] = [
    { url: "https://uno.cl/xevc", title: "Horno combi Unox XEVC-0711", about: "$7.000.000 + IVA" },
    { url: "https://dos.cl/xevc-0711", title: "Unox XEVC-0711", about: "Horno combi" },
    { url: "https://tres.cl/xevc-0711", title: "Unox XEVC-0711", about: "Horno combi" },
    { url: "https://uno.cl/p", title: "Repuesto puerta XEVC-0711", about: "$90.000 + IVA" },
    { url: "https://cuatro.cl/otro", title: "Horno combi 10 bandejas", about: "$3.000.000 + IVA" },
  ];
  const web = (over: Partial<Web> = {}): Web => ({
    search: async () => results,
    pages: async () => [],
    read: async () => ({
      markdown: "# Unox XEVC-0711\n$9.520.000 IVA incluido",
      title: null,
      image: null,
      url: null,
    }),
    ...over,
  });

  it("junta los precios del mismo modelo, con su fuente, y solo abre los sitios permitidos", async () => {
    const open = vi.fn(web().read);
    const deps = { web: web({ read: open }), allowed: new Set(["dos.cl"]) };
    const { state, estimate } = await quoteFor("horno combi Unox XEVC-0711", "XEVC-0711", deps);
    expect(state).toBe("ok");
    expect(estimate).toMatchObject({
      basis: "model",
      tax: "net",
      low: 7e6,
      typical: 7.5e6,
      high: 8e6,
    });
    expect(estimate?.offers.map((item) => item.url)).toEqual([
      "https://uno.cl/xevc",
      "https://dos.cl/xevc-0711",
    ]);
    expect(open.mock.calls).toEqual([["https://dos.cl/xevc-0711"]]);
  });

  it("si no hay precios, falta la clave o se usó el tope, lo dice y no inventa", async () => {
    const allowed = new Set<string>();
    const none = web({ search: async () => [{ url: "https://uno.cl/a", title: "Horno combi" }] });
    expect(await quoteFor("horno combi", null, { web: none, allowed })).toEqual({
      state: "nothing",
      estimate: null,
    });
    expect((await quoteFor("horno", null, { web: null, allowed })).state).toBe("not_connected");
    const limit = web({ search: () => Promise.reject(new WebError("limit")) });
    expect((await quoteFor("horno", null, { web: limit, allowed })).state).toBe("limit");
  });
});
