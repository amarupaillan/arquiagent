import { apply, type Doc, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { quoteChanges } from "../../lib/quote/changes";
import { type Catalog, itemsOf, quoteOf, type SavedLine } from "../../lib/quote/lines";
import { pesos, readPesos } from "../../lib/quote/money";
import { quotePayload } from "../../lib/quote/pdf";

const OVEN = "11111111-1111-4111-8111-111111111111";
const FRYER = "22222222-2222-4222-8222-222222222222";

type Piece = Doc["equipment"][string];
const piece = (id: string, label: string, more: Partial<Piece> = {}): Piece => ({
  id,
  label,
  footprint: { w: 1500, d: 700 },
  position: { x: 1000, y: 1000 },
  rotation: 0,
  provisional: true,
  height: 900,
  ...more,
});
const docWith = (...pieces: Piece[]): Doc => ({
  ...emptyDoc(),
  equipment: Object.fromEntries(pieces.map((item) => [item.id, item])),
});

const oven = (id: string, more: Partial<Piece> = {}): Piece =>
  piece(id, "Horno combi Unox", { catalog_id: OVEN, ...more });

const catalog: Catalog = new Map([
  [
    OVEN,
    {
      name: "Horno combi",
      brand: "Unox",
      model: "XEVC",
      dims: { w: 1500, d: 700, h: 900 },
      price: { amount: 5_000_000, currency: "CLP", kind: "estimado" },
    },
  ],
  [
    FRYER,
    {
      name: "Freidora",
      brand: "Pitco",
      model: null,
      dims: null,
      price: { amount: 2_000, currency: "USD", kind: null },
    },
  ],
]);
const NOTHING = new Map<string, SavedLine>();

const priced = (doc: Doc, price: number): Map<string, SavedLine> =>
  new Map(itemsOf(doc).map((item) => [item.key, { price, group: null }]));
const quote = (doc: Doc, saved = NOTHING) => quoteOf(itemsOf(doc), catalog, saved);

describe("lista y precios", () => {
  it("nombra el material elegido en el plano, y un material nuevo pide un precio nuevo", () => {
    const plain = docWith(piece("e1", "Mesón"), oven("e2"));
    const dressed = (material: string): Doc => ({
      ...plain,
      finishes: { "e1/top": { material }, e2: { material: "cobre" } },
    });
    const [counter, bought] = itemsOf(dressed("granito-negro"));
    expect(counter?.detail).toContain("en Granito negro");
    // Sin material elegido no se inventa uno, y el producto comprado conserva su precio.
    expect(itemsOf(plain)[0]?.detail).not.toContain(" en ");
    expect(bought?.key).toBe(itemsOf(plain)[1]?.key);

    const saved = priced(dressed("granito-negro"), 300_000);
    expect(quote(dressed("granito-negro"), saved).missing).toBe(0);
    expect(quote(dressed("roble"), saved).missing).toBe(1);
    const changes = quoteChanges(
      itemsOf(dressed("granito-negro")),
      itemsOf(dressed("roble")),
      catalog,
      saved,
    );
    expect(changes).toMatchObject([{ id: "e1", kind: "changed", delta: null }]);
  });

  it("nombra también el material elegido por partes, y manda el que se ve", () => {
    const component = { parts: { top: { material: "cobre" } } };
    const byParts = docWith(piece("e1", "Mesón", { component }));
    expect(itemsOf(byParts)[0]?.detail).toContain("en Cobre");
    const covered = { ...byParts, finishes: { "e1/top": { material: "granito-negro" } } };
    expect(itemsOf(covered)[0]?.detail).toContain("en Granito negro");
    expect(itemsOf(covered)[0]?.detail).not.toContain("Cobre");
  });

  it("una clave larga cabe en la base y sigue distinguiendo el material", () => {
    const key = (material: string) =>
      itemsOf({
        ...docWith(piece("e1", "Mesón ".repeat(80))),
        finishes: { e1: { material } },
      })[0]?.key ?? "";
    expect(key("cobre").length).toBeLessThanOrEqual(400);
    expect(key("cobre")).not.toBe(key("roble"));
  });

  it("junta iguales, separa lo que se compra de lo que se fabrica y suma con IVA", () => {
    const doc = docWith(oven("e1"), oven("e2"), piece("e3", "Mesón"));
    const saved = new Map([
      [itemsOf(doc)[2]?.key ?? "", { price: 300_001, group: null }],
    ] satisfies Array<[string, SavedLine]>);
    const result = quote(doc, saved);
    const [buy, make] = result.groups;
    expect(buy?.lines).toMatchObject([
      { name: "Horno combi", maker: "Unox XEVC", quantity: 2, unit: 5_000_000, total: 10_000_000 },
    ]);
    expect(make?.lines).toMatchObject([{ name: "Mesón", quantity: 1, total: 300_001 }]);
    expect(result).toMatchObject({
      net: 10_300_001,
      iva: 1_957_000,
      total: 12_257_001,
      missing: 0,
    });
  });

  it("sin precio no inventa: cuenta lo que falta y no lo suma", () => {
    const result = quote(docWith(oven("e1"), piece("e2", "Refrigerador")));
    expect(result).toMatchObject({ net: 5_000_000, missing: 1 });
    expect(JSON.parse(quotePayload(file(result))).totals[2][0]).toBe("Total parcial");
  });

  it("un precio en otra moneda se muestra pero no se suma", () => {
    const [buy] = quote(docWith(piece("e1", "Freidora", { catalog_id: FRYER }))).groups;
    expect(buy?.lines[0]).toMatchObject({ unit: null, library: { currency: "USD" } });
  });

  it("manda el precio escrito para este plano; cero también es un precio", () => {
    const doc = docWith(oven("e1"));
    expect(quote(doc, priced(doc, 4_500_000)).net).toBe(4_500_000);
    expect(quote(doc, priced(doc, 0))).toMatchObject({ net: 0, missing: 0 });
  });

  it("lo que ya está o se retira no se cotiza", () => {
    const doc = docWith(oven("e1", { state: "existing" }), oven("e2", { state: "demolish" }));
    expect(quote(doc)).toMatchObject({ net: 0, missing: 0 });
    expect(quote(doc).staying).toHaveLength(2);
  });

  it("se puede pasar una línea al otro grupo", () => {
    const doc = docWith(piece("e1", "Campana"));
    const key = itemsOf(doc)[0]?.key ?? "";
    expect(quote(doc).groups[1]?.lines).toHaveLength(1);
    const moved = quote(doc, new Map([[key, { price: null, group: "buy" }]]));
    expect(moved.groups[0]?.lines).toHaveLength(1);
  });

  it("un producto que ya no está en la librería sigue en la lista, sin precio", () => {
    const result = quoteOf(itemsOf(docWith(oven("e1"))), new Map(), NOTHING);
    expect(result.groups[0]?.lines[0]).toMatchObject({ name: "Horno combi Unox", unit: null });
  });

  it("los ductos se cotizan por su largo; pilares y vigas no", () => {
    const doc: Doc = {
      ...emptyDoc(),
      elements: {
        d1: {
          id: "d1",
          type: "duct",
          path: [
            { x: 0, y: 0, z: 2000 },
            { x: 3000, y: 0, z: 6000 },
          ],
          section: { kind: "round", diameter: 300 },
          base_z: 2000,
        },
        c1: {
          id: "c1",
          type: "column",
          path: [{ x: 0, y: 0 }],
          section: { kind: "rect", w: 300, d: 300 },
          base_z: 0,
        },
      },
    };
    expect(itemsOf(doc)).toMatchObject([
      { name: "Ducto", group: "make", detail: "diámetro 0,30 m · 5,00 m de largo" },
    ]);
  });
});

describe("qué cambió", () => {
  const compare = (before: Doc, after: Doc, saved = NOTHING) =>
    quoteChanges(itemsOf(before), itemsOf(after), catalog, saved);

  it("mover o girar no cambia la cotización", () => {
    const before = docWith(oven("e1"));
    const after = docWith(oven("e1", { position: { x: 4000, y: 1000 }, rotation: 90 }));
    expect(quote(after)).toEqual(quote(before));
    expect(compare(before, after)).toMatchObject([{ kind: "moved", delta: 0 }]);
  });

  it("agregar y quitar cambian el neto", () => {
    expect(compare(docWith(), docWith(oven("e1")))).toMatchObject([
      { kind: "added", delta: 5_000_000 },
    ]);
    expect(compare(docWith(oven("e1")), docWith())).toMatchObject([
      { kind: "removed", delta: -5_000_000 },
    ]);
  });

  it("otra medida deja la pieza sin precio, y al volver recupera el suyo", () => {
    const before = docWith(piece("e1", "Mesón"));
    const after = docWith(piece("e1", "Mesón", { footprint: { w: 2000, d: 700 } }));
    const saved = priced(before, 300_000);
    expect(quote(after, saved)).toMatchObject({ net: 0, missing: 1 });
    expect(compare(before, after, saved)).toMatchObject([
      {
        kind: "changed",
        delta: null,
        detail: "1,50 × 0,70 × 0,90 m pasó a 2,00 × 0,70 × 0,90 m",
      },
    ]);
    expect(quote(before, saved).net).toBe(300_000);
  });

  it("cambiar de modelo dice de cuál a cuál y cuánto", () => {
    const before = docWith(oven("e1"));
    const after = docWith(piece("e1", "Freidora", { catalog_id: FRYER }));
    const saved = priced(after, 1_000_000);
    const [item] = compare(before, after, saved);
    expect(item).toMatchObject({ kind: "changed", delta: -4_000_000 });
    expect(item?.detail).toContain("Horno combi");
  });

  it("la misma pieza con otro id no aparece como quitada y agregada", () => {
    expect(compare(docWith(oven("e1")), docWith(oven("e9")))).toEqual([]);
  });

  it("si una lectura nueva reparte los ids de otra forma, la lista es la misma", () => {
    const before = docWith(piece("e1", "Mesón"), piece("e2", "Refrigerador"));
    const after = docWith(piece("e1", "Refrigerador"), piece("e2", "Mesón"));
    expect(compare(before, after)).toEqual([]);
  });

  it("un producto con otra medida va aparte y no usa el precio de la ficha", () => {
    const before = docWith(oven("e1"), oven("e2"));
    const after = docWith(oven("e1"), oven("e2", { footprint: { w: 1800, d: 700 } }));
    const result = quote(after);
    expect(result).toMatchObject({ net: 5_000_000, missing: 1 });
    expect(result.groups[0]?.lines.map(({ quantity, resized }) => [quantity, resized])).toEqual(
      expect.arrayContaining([
        [1, false],
        [1, true],
      ]),
    );
    expect(compare(before, after)).toMatchObject([{ kind: "changed", delta: null }]);
  });

  it("dejarla como existente la saca de la cotización y lo dice", () => {
    expect(compare(docWith(oven("e1")), docWith(oven("e1", { state: "existing" })))).toMatchObject([
      { kind: "removed", detail: "queda como existente", delta: -5_000_000 },
    ]);
  });
});

describe("pesos", () => {
  it("se escriben y se leen con puntos", () => {
    expect(pesos(1250000)).toBe("$1.250.000");
    expect(pesos(-999)).toBe("-$999");
    for (const text of ["1.250.000", "$ 1.250.000", "1250000"]) {
      expect(readPesos(text)).toBe(1_250_000);
    }
    expect(readPesos(" ")).toBeNull();
    expect(readPesos("0")).toBe(0);
  });

  it("lo que no se entiende no se adivina", () => {
    for (const text of ["1.5", "1.250,50", "12.34.567", "-5", "gratis", "1e6", "2000000000"]) {
      expect(readPesos(text), text).toBeUndefined();
    }
  });
});

function file(result: ReturnType<typeof quote>) {
  return {
    company: "Techline",
    name: "Cocina",
    version: 2,
    date: "22-12-2026",
    quote: result,
    changes: [],
    against: 1,
  };
}

describe("lo que no se cotiza", () => {
  it("las sillas y las plantas del comedor quedan fuera", () => {
    const doc = docWith(
      oven("a"),
      piece("b", "Silla", { group: "furniture" }),
      piece("c", "Planta", { group: "plant" }),
    );
    expect(itemsOf(doc).map((item) => item.name)).toHaveLength(1);
    // Solo parece un mueble: sigue en la lista hasta que alguien lo confirme.
    const unsure: Doc = { ...doc, facts: { "b.label": { source: "import", sure: "assumed" } } };
    expect(itemsOf(unsure)).toHaveLength(2);
    expect(itemsOf(unsure).find(({ id }) => id === "b")?.detail).toContain("por confirmar");
    // Con nombre de equipo se cotiza aunque su grupo diga otra cosa, venga de donde venga el cambio.
    expect(itemsOf(docWith(piece("b", "Mesa de trabajo", { group: "furniture" })))).toHaveLength(1);
    const table = docWith(piece("b", "Mesa", { group: "furniture" }));
    const renamed = resolveCommand(
      table,
      { verb: "set_component", id: "b", changes: [], label: "Mesa de trabajo" },
      { kind: "plan", rotation_deg: 0 },
    );
    if (renamed.kind !== "ops") throw new Error(renamed.kind);
    const after = apply(table, renamed.ops);
    if (!after.ok) throw new Error(after.error.message);
    expect(after.value.equipment.b).not.toHaveProperty("group");
    expect(itemsOf(after.value)).toHaveLength(1);
  });
});
