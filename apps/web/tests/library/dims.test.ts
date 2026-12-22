import { describe, expect, it } from "vitest";

import { readDims } from "../../lib/library/dims";

const dims = (text: string) => readDims(text).dims;

describe("medidas de una página", () => {
  it("lee las fichas de fabricantes como vienen", () => {
    // Unox, tal cual sale su página.
    expect(
      readDims("Dimensions\n\nWidth750 mm\n\nDepth783 mm\n\nHeight843 mm\n\nWeight104 kg"),
    ).toEqual({
      dims: { w: 750, d: 783, h: 843 },
      source: "Width750 mm Depth783 mm Height843 mm",
      unclear: false,
    });
    // True: pulgadas y milímetros en columnas.
    expect(
      dims(
        "| Dimensions | Imperial | Metric |\n|-|-|-|\n| Width | 54–1/8 | 1375 |\n| Depth | 29–1/2 | 750 |\n| Height | 78–3/8 | 1991 |\n| CORD LENGTH | 9 | 2.74 |",
      ),
    ).toEqual({ w: 1375, d: 750, h: 1991 });
    expect(dims("Ancho: 45 cm · Fondo: 52,5 cm · Alto: 81 cm")).toEqual({ w: 450, d: 525, h: 810 });
    expect(dims("Dimensiones (ancho x fondo x alto): 1.200 x 700 x 900 mm")).toEqual({
      w: 1200,
      d: 700,
      h: 900,
    });
    expect(dims("750 x 783 x 843 mm (W x D x H)")).toEqual({ w: 750, d: 783, h: 843 });
    expect(dims("Height (mm): 843, Width (mm): 750, Depth (mm): 783")).toEqual({
      w: 750,
      d: 783,
      h: 843,
    });
  });

  it("sin unidad, sin nombre o incompletas no son medidas", () => {
    expect(dims("Width 750 Depth 783 Height 843")).toBeNull();
    expect(dims("750 x 783 x 843 mm")).toBeNull();
    expect(dims("Width 750 mm, Depth 783 mm")).toBeNull();
    expect(dims("Horno de 7 bandejas, 104 kg")).toBeNull();
    // Fuera de lo que cabe en un recinto.
    expect(dims("Width 2 mm Depth 783 mm Height 843 mm")).toBeNull();
    expect(dims("Width 7 m Depth 783 mm Height 843 mm")).toBeNull();
  });

  it("dos tamaños distintos se preguntan; el mismo en pulgadas y milímetros, no", () => {
    const one = "Width 750 mm Depth 783 mm Height 843 mm";
    expect(readDims(`${one}\n\nXL\n\nWidth 900 mm Depth 900 mm Height 1000 mm`)).toEqual({
      dims: null,
      source: null,
      unclear: true,
    });
    expect(dims(`${one}\n\nWidth 29.5 in Depth 30.8 in Height 33.2 in`)).toEqual({
      w: 750,
      d: 783,
      h: 843,
    });
  });

  it("la caja, el hueco de adentro y las partes no son el producto", () => {
    const one = "Width 750 mm Depth 783 mm Height 843 mm";
    const product = { w: 750, d: 783, h: 843 };
    expect(dims(`${one}\n\nPacking\n\nWidth 900 mm\n\nDepth 900 mm\n\nHeight 1000 mm`)).toEqual(
      product,
    );
    expect(dims(`Medidas de embalaje: Ancho 900 mm Fondo 950 mm Alto 1100 mm`)).toBeNull();
    expect(dims(`Dimensiones interiores: Ancho 900 mm Fondo 950 mm Alto 1100 mm`)).toBeNull();
    expect(dims(`Packing (W x D x H): 900 x 950 x 1100 mm`)).toBeNull();
    expect(
      dims(`Packing: Width 900 mm Depth 950 mm Height 1100 mm\nProduct dimensions\n${one}`),
    ).toEqual(product);
    expect(dims("Width 500 mm Depth 550 mm Seat Height 450 mm Height 820 mm")).toEqual({
      w: 500,
      d: 550,
      h: 820,
    });
    // Una parte que no conocemos: dos altos distintos juntos se preguntan.
    expect(readDims("Width 500 mm Depth 550 mm Rim Height 450 mm Height 820 mm").unclear).toBe(
      true,
    );
  });

  it("varios modelos en columnas se preguntan", () => {
    const table = (head: string, ...rows: string[]) => [head, "|-|-|-|", ...rows].join("\n");
    expect(
      readDims(
        table(
          "| | A | B |",
          "| Width | 600 mm | 1200 mm |",
          "| Depth | 700 mm | 700 mm |",
          "| Height | 900 mm | 900 mm |",
        ),
      ),
    ).toMatchObject({ dims: null, unclear: true });
    expect(
      readDims(
        table(
          "| Dim | Metric A-1 | Metric A-2 |",
          "| Width | 600 | 1200 |",
          "| Depth | 700 | 700 |",
          "| Height | 900 | 900 |",
        ),
      ),
    ).toMatchObject({ dims: null, unclear: true });
  });

  it("respeta la unidad del título de la columna", () => {
    const table = (head: string) =>
      `| Dimensions | Imperial | ${head} |\n|-|-|-|\n| Width | 29 | 75 |\n| Depth | 27 | 70 |\n| Height | 35 | 90 |`;
    expect(dims(table("Metric (cm)"))).toEqual({ w: 750, d: 700, h: 900 });
    expect(dims(table("Metric"))).toBeNull();
    expect(dims(table("Metric (m)"))).toBeNull();
  });

  it("no se queda pegado con una página hostil", () => {
    const start = Date.now();
    readDims("width ".repeat(40_000) + "1 x ".repeat(40_000) + "| ".repeat(40_000));
    readDims(`w${" ".repeat(100_000)}1`);
    readDims("1".repeat(200_000));
    const gap = " ".repeat(60_000);
    readDims(`1${gap}x1${gap}x1${gap}!`);
    readDims(`1${"\u00a0\n".repeat(60_000)}x`);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
