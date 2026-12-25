import { describe, expect, it } from "vitest";

import { NO_DIMS, readDims, sameDims, typedOf } from "../../components/library/dims";
import {
  countText,
  dimsNote,
  dimsText,
  inFilter,
  internetNotice,
  makerOf,
  missingText,
  factLines,
  originTag,
  partsOf,
  photoPage,
  supplierLines,
  tagsOf,
} from "../../components/library/say";
import { GENERIC } from "../../lib/library/kinds";
import type { Product } from "../../lib/library/types";

const generic = GENERIC[0]!;
const oven: Product = {
  ...generic,
  id: "11111111-1111-4111-8111-111111111111",
  name: "Horno combi",
  brand: "Unox",
  model: "XEVC-0711",
  generic: false,
  tag: "certified",
  dims: { w: 750, d: 783, h: 843 },
};

describe("palabras de la librería", () => {
  it("las medidas van en centímetros y con coma", () => {
    expect(dimsText(oven.dims)).toBe("75 × 78,3 × 84,3 cm");
    expect(dimsText(null)).toBe("Sin medidas");
  });

  it("lo que no está confirmado siempre se dice", () => {
    const texts = (product: Product) => tagsOf(product).map((tag) => tag.text);
    expect(texts(generic)).toEqual(["Medidas supuestas"]);
    expect(texts({ ...oven, confirmed: false, dims: null })).toEqual([
      "Por confirmar",
      "Sin medidas",
    ]);
    expect(texts({ ...oven, confirmed: true })).toEqual(["Confirmado"]);
  });

  it("la foto que no se guardó se enlaza, y solo si es una página segura", () => {
    const at = (spec: string) => photoPage({ ...oven, facts: [{ type: "photo", spec }] });
    const href = "https://www.unox.com/es/horno";
    expect(at(href)).toEqual({ href, site: "unox.com" });
    for (const bad of ["javascript:alert(1)", "http://unox.com/", "sin foto"]) {
      expect(at(bad)).toBeNull();
    }
    expect(photoPage(oven)).toBeNull();
  });

  it("dice de quién es, o que es genérica", () => {
    expect(makerOf(oven)).toBe("Unox XEVC-0711");
    expect(makerOf(generic)).toBe("Genérica");
  });

  it("la etiqueta dice qué es, y lo que no se edita lleva candado", () => {
    expect(originTag(oven)).toEqual({ tone: "good", text: "Original Unox", locked: true });
    const others = (["own", "ai", "file", "base"] as const).map((tag) =>
      originTag({ tag, brand: null, name: "Horno", source: null }),
    );
    expect(others.map(({ text }) => text)).toEqual([
      "Propio, editable",
      "Hecho por la IA, editable",
      "Origen por confirmar",
      "Genérico, editable",
    ]);
    expect(others.map(({ locked }) => locked === true)).toEqual([false, false, true, false]);
  });

  it("cuenta las partes de un componente propio en palabras", () => {
    const table = { name: "Mesón 1200 × 700", category: "mesón" };
    expect(partsOf({ ...table, build: { stand: "wall", splashback: true } })).toEqual([
      "Sin patas, en voladizo desde el muro",
      "Con respaldo",
    ]);
    expect(partsOf(table)).toEqual([]);
  });

  it("cuenta lo guardado aparte de lo genérico", () => {
    expect(countText([generic])).toBe("Todavía no hay equipos guardados y 1 piezas genéricas");
    expect(countText([oven, generic, generic])).toBe("1 equipo guardado y 2 piezas genéricas");
  });

  it("filtra por familia y por lo que falta confirmar", () => {
    expect(inFilter({ ...oven, confirmed: false }, "unconfirmed")).toBe(true);
    expect(inFilter(generic, "unconfirmed")).toBe(false);
    expect(inFilter(oven, "furniture")).toBe(false);
    expect(inFilter(oven, "all")).toBe(true);
  });

  it("sin la clave dice cuál falta y dónde se pone", () => {
    const notice = internetNotice({ internet: "not_connected", polyhaven: "ok", candidates: [] });
    expect(notice?.text).toContain("FIRECRAWL_API_KEY");
    expect(notice?.text).toContain("apps/web/.env.local");
    expect(internetNotice({ internet: "ok", polyhaven: "ok", candidates: [] })).toBeNull();
  });

  it("cuenta cómo le fue a cada empresa", () => {
    const lines = supplierLines({
      query: "abatidor",
      suppliers: [
        { name: "Unox", site: "unox.com", state: "ok", found: 1 },
        { name: "True", site: "truemfg.com", state: "nothing", found: 0 },
      ],
    });
    expect(lines.map((line) => line.text)).toEqual([
      "Unox: 1 opción",
      "True no tiene «abatidor» en su sitio",
    ]);
  });

  it("dos tamaños en la página es una duda y no una medida", () => {
    expect(dimsNote({ dims: null, dimsSource: null, dimsUnclear: true })).toContain("más de un");
    expect(missingText([])).toBeNull();
    expect(missingText(["photo", "model"])).toContain("la foto ni el archivo 3D");
  });
});

describe("medidas escritas", () => {
  it("van en centímetros, las tres o ninguna", () => {
    expect(readDims({ w: "75", d: "78,3", h: "84.3" }, null)).toEqual({
      kind: "dims",
      dims: { w: 750, d: 783, h: 843 },
    });
    expect(readDims(NO_DIMS, null)).toEqual({ kind: "empty" });
    expect(readDims({ w: "75", d: "", h: "" }, null)).toEqual({
      kind: "wrong",
      message: "Falta: fondo y alto.",
    });
    expect(readDims({ w: "hola", d: "78", h: "84" }, null).kind).toBe("wrong");
    expect(readDims({ w: "0", d: "78", h: "84" }, null).kind).toBe("wrong");
  });

  it("lo que se muestra se vuelve a leer igual", () => {
    const read = readDims(typedOf(oven.dims), oven.dims);
    expect(read.kind === "dims" && sameDims(read.dims, oven.dims)).toBe(true);
  });
});

it("la ficha dice lo que lleva, lo que no lleva y lo que no se sabe", () => {
  const lines = factLines([
    { type: "power", spec: "400 V, trifásico" },
    { type: "power", spec: "10,8 kW" },
    { type: "none", spec: "gas" },
    { type: "note", spec: "Falta el peso." },
  ]);
  expect(Object.fromEntries(lines)).toMatchObject({
    Electricidad: "400 V, trifásico · 10,8 kW",
    Gas: "No lleva",
    Desagüe: "Sin dato",
    Peso: "Sin dato",
  });
});

it("con la ficha de un distribuidor también es un original, pero no va en verde", () => {
  const dealer = { tag: "file", brand: "Unox", name: "Horno", source: null } as const;
  expect(originTag(dealer)).toEqual({ tone: "plain", text: "Original Unox", locked: true });
});
