import { describe, expect, it } from "vitest";

import { CodeList, type SheetDetail } from "../../lib/imports/code-names";
import type { ImportPiece, LooseText } from "../../lib/imports/contract";
import {
  detailFrom,
  matchRow,
  type SheetRow,
  sheetRows,
  together,
  wrongCounts,
} from "../../lib/imports/sheet";
import type { Product } from "../../lib/library/types";

const product = (over: Partial<Product>): Product => ({
  id: "p1",
  tag: "certified",
  name: "Horno combi",
  brand: "Rational",
  model: "iCombi Pro 6-1/1",
  family: "equipment",
  category: "Horno combi",
  dims: { w: 850, d: 842, h: 804 },
  mount: null,
  photo: null,
  model3d: null,
  source: null,
  license: null,
  licenseUrl: null,
  attribution: null,
  confirmed: true,
  generic: false,
  ...over,
});
const row = (over: Partial<SheetRow>): SheetRow => ({
  code: "10",
  name: "Horno combi",
  brand: null,
  model: null,
  quantity: null,
  size: null,
  mm: null,
  ...over,
});
const ids = (found: ReturnType<typeof matchRow>): string[] =>
  found.state === "proposed" ? found.products.map((item) => item.id) : [];

describe("calzar una fila de la ficha con la librería", () => {
  const oven = product({});
  const other = product({ id: "p2", brand: "Unox", model: "XEVC-0711-GPLM", dims: null });

  it("misma marca y modelo es ese producto, aunque esté escrito distinto", () => {
    const found = matchRow(row({ brand: "RATIONAL", model: "ICOMBI PRO 6 1/1" }), [other, oven]);
    expect(found).toEqual({ state: "matched", by: "model", product: oven });
  });

  it("la marca corta y la larga son la misma, y una que solo empieza igual no", () => {
    const long = product({ brand: "Electrolux Professional", model: "ECOE61T2" });
    const short = product({ brand: "Electrolux", model: "ECOE61T2" });
    const said = (brand: string) => row({ brand, model: "ECOE61T2" });
    expect(matchRow(said("ELECTROLUX"), [long]).state).toBe("matched");
    expect(matchRow(said("Electrolux Professional"), [short]).state).toBe("matched");
    expect(matchRow(said("Electro"), [long]).state).toBe("none");
  });

  it("si los números se separan distinto, se propone y no se da por calzado", () => {
    const pairs = [
      ["HC 1.5", "HC 15"],
      ["6-1/1", "61/1"],
    ] as const;
    for (const [sheet, library] of pairs) {
      const item = product({ model: library });
      expect(ids(matchRow(row({ brand: "Rational", model: sheet }), [item]))).toEqual(["p1"]);
    }
    const coded = product({ model: "SkyLine 101 (727738)" });
    expect(matchRow(row({ brand: "Rational", model: "727738" }), [coded]).state).toBe("matched");
  });

  it("el mismo modelo con otras medidas se propone", () => {
    const said = row({ brand: "Rational", model: "iCombi Pro 6-1/1" });
    const wide = { ...said, mm: { w: 1900, d: 842, h: null } };
    expect(ids(matchRow(wide, [oven]))).toEqual(["p1"]);
    const same = { ...said, mm: { w: 850, d: 840, h: 804 } };
    expect(matchRow(same, [oven]).state).toBe("matched");
  });

  it("sin marca, basta el código del modelo", () => {
    const found = matchRow(row({ name: "Equipo", model: "xevc 0711 gplm" }), [oven, other]);
    expect(found).toEqual({ state: "matched", by: "code", product: other });
  });

  it("un modelo corto sin marca se propone y no se aplica", () => {
    const short = product({ brand: "Fagor", model: "600" });
    expect(ids(matchRow(row({ model: "600" }), [short]))).toEqual(["p1"]);
  });

  it("dos productos iguales se proponen: no se elige por la persona", () => {
    const twin = product({ id: "p3" });
    const found = matchRow(row({ brand: "Rational", model: "iCombi Pro 6-1/1" }), [oven, twin]);
    expect(ids(found)).toEqual(["p1", "p3"]);
  });

  it("lo que solo se parece se propone, y otra marca u otra medida no", () => {
    expect(ids(matchRow(row({}), [oven, other]))).toEqual(["p1", "p2"]);
    expect(matchRow(row({ brand: "Convotherm" }), [oven, other]).state).toBe("none");
    expect(ids(matchRow(row({ mm: { w: 1800, d: 900, h: null } }), [oven]))).toEqual([]);
    const sized = row({ mm: { w: 850, d: 840, h: null } });
    expect(ids(matchRow(sized, [other, oven]))[0]).toBe("p1");
  });

  it("no calza con una pieza genérica ni con un equipo que no se reconoce", () => {
    expect(matchRow(row({}), [product({ generic: true })]).state).toBe("none");
    expect(matchRow(row({ name: "Cosa rara" }), [oven]).state).toBe("none");
  });
});

const list = (items: Record<string, string>, quantities: Record<string, number> = {}): CodeList =>
  CodeList.parse({
    items: Object.entries(items).map(([code, name]) => ({ code, name })),
    unclear: [],
    details: Object.entries(quantities)
      .map(([code, quantity]) => ({ ...row({ code }), quantity }))
      .map(({ name: _name, ...detail }) => detail),
  });
const pieces = (...codes: string[]): ImportPiece[] =>
  codes.map((code, i) => ({
    id: `e${i}`,
    kind: "equipment",
    name: `Equipo ${code}`,
    sure: "assumed",
    why: "",
    clues: [code],
  }));

describe("comparar la ficha con el plano", () => {
  it("dice qué cantidad no cuadra, contando lo escrito sin su dibujo", () => {
    const sheet = list({ K1: "Horno", K2: "Mesón", K3: "Campana" }, { K1: 2, K2: 4, K3: 1 });
    const open: LooseText[] = [{ kind: "code", subject: "K2", text: "¿Cuál?", at: [[1, 1]] }];
    // K3 no está en el plano: eso lo dice el cruce de la lista, y no se repite aquí.
    expect(wrongCounts(sheet, pieces("K1", "K1", "K2", "K2", "K9"), open)).toEqual([
      { code: "K2", name: "Mesón", sheet: 4, plan: 3 },
    ]);
  });

  it("una fila sin letra cuenta los de todas las zonas", () => {
    expect(wrongCounts(list({ "5": "Mesón" }, { "5": 3 }), pieces("K5", "M5", "B5"), [])).toEqual(
      [],
    );
  });

  it("sin cantidad en la ficha no reclama", () => {
    expect(wrongCounts(list({ K1: "Horno" }), pieces("K1", "K1"), [])).toEqual([]);
  });

  it("cada fila lleva sus datos, y la que no los tiene queda en blanco", () => {
    const [one, two] = sheetRows(list({ K1: "Horno", K2: "Mesón" }, { K1: 2 }));
    expect([one?.quantity, two?.quantity, two?.name]).toEqual([2, null, "Mesón"]);
  });
});

describe("lo que copió la IA de una foto", () => {
  const copied = { brand: " - ", model: "XR-10", quantity: 2, size: "85 x 78,3 x 105 cm" };

  it("las medidas valen si traen su unidad", () => {
    expect(detailFrom("1", copied)).toEqual({
      code: "1",
      brand: null,
      model: "XR-10",
      quantity: 2,
      size: "85 x 78,3 x 105 cm",
      mm: { w: 850, d: 783, h: 1050 },
    });
    expect(detailFrom("1", { ...copied, size: "85x78x105" }).mm).toBeNull();
    expect(detailFrom("1", { ...copied, quantity: 2.5 }).quantity).toBeNull();
    expect(detailFrom("1", { ...copied, size: "1.900x700 mm" }).mm).toEqual({
      w: 1900,
      d: 700,
      h: null,
    });
  });

  it("el mismo código en dos filas suma, y no elige entre dos modelos", () => {
    const one: SheetDetail = detailFrom("1", copied);
    const both = together(one, { ...one, model: "XR-20", quantity: 3 });
    expect([both.quantity, both.model, both.mm]).toEqual([5, null, one.mm]);
  });
});
