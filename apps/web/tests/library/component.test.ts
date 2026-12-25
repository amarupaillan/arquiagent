import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { componentText, isBase, type Made, madeOf, nameOfMade } from "../../lib/library/component";
import { GENERIC } from "../../lib/library/kinds";
import { componentKey } from "../../lib/library/own";
import { labelOf } from "../../lib/library/place";
import { brandIn } from "../../lib/library/brands";
import { fixedDims, isFixed, standingOf, tagFor } from "../../lib/library/tags";
import type { Product } from "../../lib/library/types";

const shelf: Made = {
  label: "Repisa de rejilla",
  footprint: { w: 1200, d: 300 },
  height: 400,
  mount: "wall",
  component: { parts: { shelf: { surface: { kind: "grid", pitch: 25, bar: 4 } } } },
};

describe("cuándo dos componentes son iguales", () => {
  const key = componentKey(shelf);

  it("la huella es estable y no depende del orden, los nombres, las notas ni lo vacío", () => {
    expect(key).toMatch(/^own:[0-9a-f]{64}$/);
    const same: Made = {
      ...shelf,
      label: "repisa de rejilla de la loza",
      footprint: { d: 300.2, w: 1199.8 },
      build: {},
      component: {
        parts: {
          post: {},
          shelf: {
            approx: "sin las puntas",
            name: "la de arriba",
            surface: { bar: 4, pitch: 25, kind: "grid" },
          },
        },
      },
    };
    expect(componentKey(same)).toBe(key);
  });

  it("lo que el plano no dice vale lo mismo que decir lo normal", () => {
    const { height: _height, mount: _mount, ...unsaid } = shelf;
    expect(componentKey(unsaid)).toBe(key);
    const table: Made = { label: "Mesón", footprint: { w: 2000, d: 700 } };
    expect(componentKey({ ...table, build: { shelf: true, splashback: false } })).toBe(
      componentKey(table),
    );
  });

  it.each<[string, Partial<Made>]>([
    ["otra medida", { footprint: { w: 1201, d: 300 } }],
    ["otro alto", { height: 500 }],
    ["otro montaje", { mount: "floor" }],
    ["otro tipo", { label: "Estantería" }],
    ["sin sus partes", { component: undefined }],
    ["otro material", { component: { ...shelf.component!, material: "cobre" } }],
    ["otro armado", { build: { stand: "wall" } }],
  ])("%s es otro componente", (_name, change) => {
    expect(componentKey({ ...shelf, ...change })).not.toBe(key);
  });

  it("los quemadores van en el nombre y cambian la forma", () => {
    const range = { footprint: { w: 900, d: 800 }, label: "Cocina 4 quemadores" };
    expect(componentKey(range)).not.toBe(
      componentKey({ ...range, label: "Cocina de 6 quemadores" }),
    );
  });

  it("de lo que no tiene forma conocida, cuenta cómo se llama", () => {
    const box = { footprint: { w: 900, d: 800 }, component: shelf.component };
    expect(componentKey({ ...box, label: "Tandoor" })).not.toBe(
      componentKey({ ...box, label: "Abatidor" }),
    );
  });

  it("una genérica sin cambios es la de siempre", () => {
    for (const base of GENERIC) expect(isBase(madeOf(base)), base.name).toBe(true);
    const counter = madeOf(GENERIC.find((item) => item.id === "base:counter")!);
    expect(isBase({ ...counter, label: "mesón de la entrada" })).toBe(true);
    expect(isBase({ ...counter, build: { stand: "wall" } })).toBe(false);
    expect(isBase({ ...counter, footprint: { w: 1600, d: 700 } })).toBe(false);
  });
});

describe("cómo se llama", () => {
  it("dice qué es, cuánto mide y qué la distingue", () => {
    expect(nameOfMade(shelf)).toBe("Repisa de rejilla 1200 × 300");
    expect(nameOfMade({ ...shelf, label: "repisa", height: 500 })).toBe(
      "Repisa 1200 × 300 × 500, de rejilla",
    );
    expect(
      nameOfMade({
        label: "mesón",
        footprint: { w: 2000, d: 700 },
        build: { shelf: false, splashback: true },
        component: { material: "acero-inox-304", parts: { top: { material: "cobre" } } },
      }),
    ).toBe("Mesón 2000 × 700, de acero inox 304, con partes de cobre, sin repisa, con respaldo");
  });

  it("puesto en el plano no lleva la medida, y guardado de nuevo no la repite", () => {
    const name = nameOfMade({ ...shelf, label: "repisa" });
    const own: Product = {
      ...GENERIC[0]!,
      id: "x",
      tag: "own",
      generic: false,
      category: "repisa",
      name,
    };
    expect(labelOf(own)).toBe("Repisa");
    expect(nameOfMade({ ...shelf, label: name })).toBe(name);
  });

  it("cabe en la base aunque tenga de todo", () => {
    const parts = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`shelf_${i}`, { material: `material-largo-${i}` }]),
    );
    const name = nameOfMade({ ...shelf, label: "Repisa ".repeat(17), component: { parts } });
    expect(name.length).toBeLessThanOrEqual(120);
  });
});

describe("la etiqueta sale del origen", () => {
  const web = {
    source_key: "web:https://www.unox.com/x",
    source_url: "https://www.unox.com/x",
    brand: "Unox",
  };
  it("de marca: del sitio, con su marca", () => {
    expect(tagFor(web)).toBe("certified");
    expect(tagFor({ ...web, brand: null })).toBe("file");
    expect(tagFor({ ...web, brand: " " })).toBe("file");
    expect(tagFor({ ...web, source_url: "https://otra.com/x" })).toBe("file");
    expect(tagFor({ ...web, source_key: "polyhaven:https://polyhaven.com/a/x" })).toBe("file");
    expect(tagFor({ ...web, source_key: null })).toBe("file");
  });
  it("lo que dice la base no convierte nada en de marca, ni al revés", () => {
    expect(tagFor({ ...web, tag: "own" })).toBe("certified");
    const own = { source_key: "own:1", source_url: null, brand: null };
    expect(tagFor({ ...own, tag: "certified" })).toBe("own");
    expect(tagFor({ ...own, tag: "ai" })).toBe("ai");
  });
  it("las medidas de uno de marca solo se completan", () => {
    const dims = { w: 1, d: 1, h: 1 };
    const oven = { brand: "Unox", name: "Horno" };
    for (const tag of ["certified", "file"] as const) {
      expect(fixedDims({ ...oven, tag, dims })).toBe(true);
      expect(fixedDims({ ...oven, tag, dims: null })).toBe(false);
    }
    const plant = { tag: "file", brand: null, name: "Planta" } as const;
    const source = { site: "polyhaven.com", url: "https://polyhaven.com/a/x" };
    expect(fixedDims({ ...plant, source, dims })).toBe(false);
  });

  it("con marca es un original, venga de donde venga; lo dudoso queda bloqueado", () => {
    const at = (site: string) => ({ site, url: `https://${site}/x` });
    const item = { name: "Horno combi", brand: null, source: null };
    const cases = [
      [{ ...item, tag: "certified", brand: "Unox" }, "original", true],
      [{ ...item, tag: "file", brand: "Rational", source: at("maigas.cl") }, "original", true],
      [{ ...item, tag: "file", source: at("tienda.cl") }, "unsure", true],
      [{ ...item, tag: "file" }, "unsure", true],
      [{ ...item, tag: "file", source: at("polyhaven.com") }, "free", false],
      [{ ...item, tag: "own" }, "own", false],
      [{ ...item, tag: "ai" }, "ai", false],
      [{ ...item, tag: "ai", name: "Horno Rational 6 bandejas" }, "unsure", true],
      [{ ...item, tag: "base" }, "base", false],
    ] as const;
    for (const [product, standing, fixed] of cases) {
      expect(standingOf(product), standing).toBe(standing);
      expect(isFixed(product), standing).toBe(fixed);
    }
  });

  it("reconoce la marca en un nombre, sin confundirla con palabras corrientes", () => {
    expect(brandIn("Horno RATIONAL iCombi")).toBe("Rational");
    expect(brandIn("batidora robot-coupe")).toBe("Robot Coupe");
    for (const text of ["Mesón de 1 metro", "Repisa imperial", "Horno racional", "Campana mural"]) {
      expect(brandIn(text), text).toBeNull();
    }
  });

  it("un mueble para un equipo de marca es propio; el equipo de marca para algo, no", () => {
    const item = { brand: null, source: null };
    for (const text of [
      "Mesón para horno Rational",
      "Mesón de acero para el horno combi Rational iCombi",
      "Base para horno Unox",
      "Base para Rational",
      "Repisa para Robot Coupe",
      "Repisa para licuadora Vitamix",
      "Soporte para 2 freidoras Pitco",
    ]) {
      expect(brandIn(text), text).toBeNull();
      expect(standingOf({ ...item, tag: "own", name: text }), text).toBe("own");
      expect(standingOf({ ...item, tag: "file", brand: "Rational", name: text })).toBe("original");
    }
    for (const [text, brand] of [
      ["Horno para pizza Rational", "Rational"],
      ["Mesa para pizza True", "True"],
      ["Mesa refrigerada para horno True", "True"],
      ["Refrigerador para cocina True", "True"],
      ["Mesón Coreco para horno Rational", "Coreco"],
      ["Estantería para cocina Cambro", "Cambro"],
      ["Campana para horno Halton", "Halton"],
    ] as const) {
      expect(brandIn(text), text).toBe(brand);
    }
  });
});

it("el texto que se compara no trae nada del plano", () => {
  expect(componentText(shelf)).not.toContain("Repisa");
});
