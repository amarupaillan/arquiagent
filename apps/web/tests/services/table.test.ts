import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { SHEETS, factsOfSheet } from "../../lib/library/sheets";
import { readNeeds } from "../../lib/library/portal/needs";
import { type Fact, servicesOf, type ServiceProduct } from "../../lib/services/table";
import { cellText, powerText, rowNotes } from "../../lib/services/text";

type Piece = Doc["equipment"][string];
const OVEN = "11111111-1111-4111-8111-111111111111";
const FRYER = "22222222-2222-4222-8222-222222222222";

const piece = (id: string, more: Partial<Piece> = {}): Piece => ({
  id,
  label: "horno combi",
  footprint: { w: 850, d: 842 },
  position: { x: 1000, y: 1000 },
  rotation: 0,
  provisional: true,
  height: 804,
  catalog_id: OVEN,
  ...more,
});
const docWith = (...pieces: Piece[]): Doc => ({
  ...emptyDoc(),
  equipment: Object.fromEntries(pieces.map((item) => [item.id, item])),
});
const fact = (type: string, spec: string): Fact => ({ type, spec, source: "ficha.pdf · frase" });
const product = (facts: Fact[], more: Partial<ServiceProduct> = {}): ServiceProduct => ({
  name: "Horno combi",
  brand: "Rational",
  model: "iCombi Pro 6-1/1",
  dims: { w: 850, d: 842, h: 804 },
  url: "https://ejemplo.cl/ficha",
  confirmed: true,
  facts,
  ...more,
});
const table = (doc: Doc, facts: Fact[], more: Partial<ServiceProduct> = {}) =>
  servicesOf(doc, new Map([[OVEN, product(facts, more)]]));
/** La suma de un solo equipo con esos datos de electricidad. */
const sumOf = (...specs: string[]) =>
  table(docWith(piece("a")), [...specs.map((spec) => fact("power", spec)), fact("none", "gas")])
    .power;

describe("cuadro de instalaciones", () => {
  it("no confunde lo que lleva, lo que no lleva y lo que no se sabe", () => {
    const [row] = table(docWith(piece("a")), [
      fact("power", "400 V"),
      fact("power", "10,8 kW"),
      fact("none", "gas"),
    ]).rows;
    expect(row).toMatchObject({ sheet: "read", maker: "Rational iCombi Pro 6-1/1" });
    expect(cellText(row!.cells.power)).toBe("400 V · 10,8 kW");
    expect(cellText(row!.cells.gas)).toBe("No lleva");
    expect(cellText(row!.cells.drain)).toBe("Sin dato");
  });

  it("junta equipos iguales y deja al final los que no tienen ficha", () => {
    const plain: Partial<Piece> = { label: "asador", catalog_id: undefined };
    const { rows } = table(docWith(piece("a", plain), piece("b"), piece("c")), [
      fact("drain", "DN 50"),
    ]);
    expect(rows.map(({ name, quantity, sheet }) => [name, quantity, sheet])).toEqual([
      ["Horno combi", 2, "read"],
      ["Asador", 1, "none"],
    ]);
    expect(Object.values(rows[1]!.cells).every(({ state }) => state === "unknown")).toBe(true);
    expect(rowNotes(rows[1]!)).toEqual(["Sin ficha: elija el equipo en la librería"]);
  });

  it("un producto que ya no está en la librería queda sin datos, no con otros", () => {
    const { rows } = table(docWith(piece("a", { catalog_id: FRYER })), [fact("gas", "3/4")]);
    expect(rows[0]).toMatchObject({ sheet: "none", maker: "" });
    expect(rows[0]!.cells.gas).toEqual({ state: "unknown" });
  });

  it("lo que ya está va aparte y no suma; lo que se retira no aparece", () => {
    const { rows, existing, power } = table(
      docWith(piece("a", { state: "existing" }), piece("b", { state: "demolish" })),
      [fact("power", "10,8 kW")],
    );
    expect(rows).toEqual([]);
    expect(existing).toHaveLength(1);
    expect(power).toEqual({ watts: 0, counted: 0, missing: 0 });
  });

  it("avisa si la ficha está por confirmar o la pieza mide otra cosa", () => {
    const { rows } = table(
      docWith(piece("a", { footprint: { w: 1200, d: 842 } })),
      [fact("gas", '3/4"')],
      { confirmed: false },
    );
    expect(rowNotes(rows[0]!)).toEqual([
      "Ficha por confirmar",
      "En el plano no mide lo que dice la ficha",
    ]);
  });
});

describe("lo que se fabrica", () => {
  it("un mesón no pide ficha ni cuenta como potencia que falta; una campana sí", () => {
    const made = (id: string, label: string) => piece(id, { label, catalog_id: undefined });
    const { rows, power } = table(docWith(made("a", "mesón"), made("b", "campana")), []);
    expect(rows.map(({ name, sheet }) => [name, sheet])).toEqual([
      ["Campana", "none"],
      ["Mesón", "made"],
    ]);
    expect(cellText(rows[1]!.cells.power)).toBe("Sin dato");
    expect(power.missing).toBe(1);
  });
});

describe("suma de potencia", () => {
  it.each([
    ["10,8 kW", 10_800],
    ["10.8 kW", 10_800],
    ["251 W", 251],
    ["3,4 kW; 14,7 A; fusible 16 A", 3400],
    ["12,5 kW en total", 12_500],
  ])("lee %s", (spec, watts) => {
    expect(sumOf("400 V, trifásico", spec)).toEqual({ watts, counted: 1, missing: 0 });
  });

  it.each([
    ["3 kW a 208 V / 4 kW a 240 V"],
    ["9,4 kW (16 A) a 17,5 kW (32 A), versión estándar"],
    ["616/667/744 W a 220/230/240 V, 50 Hz"],
    ["Calefacción eléctrica del estanque: 15 kW"],
    ["1.500 W"],
    ["1,500 W"],
    ["14,400 W"],
    ["1,500 kW"],
    ["1500 W x 2"],
    ["1500 W (2 ×)"],
    ["1500 W por zona"],
    ["2 x 1500 W"],
    ["Motor 3 HP"],
    ["400 V, trifásico"],
  ])("no elige en %s", (spec) => {
    expect(sumOf(spec)).toEqual({ watts: 0, counted: 0, missing: 1 });
  });

  it("no elige entre dos versiones escritas en datos distintos", () => {
    expect(sumOf("6 kW", "9 kW").missing).toBe(1);
  });

  it("no toma por eléctrica la potencia de un equipo a gas", () => {
    const { power } = table(docWith(piece("a")), [fact("power", "30 kW"), fact("gas", "GLP")]);
    expect(power).toEqual({ watts: 0, counted: 0, missing: 1 });
  });

  it.each([
    ["Potencia: 28 kW"],
    ["Potencia: 28 kW (encendido eléctrico)"],
    ["Power: 28 kW (electric ignition)"],
    // Con dos valores, la librería no guarda el tipo de gas: el equipo ya no parece a gas.
    ["Potencia: 28 kW\n| Tipo de gas | GN | GLP |"],
  ])("una potencia a secas no se toma por eléctrica, y se avisa: %s", (text) => {
    const facts = readNeeds(text).flatMap(({ type, spec, source }) =>
      spec === null ? [] : [{ type, spec, source: `ficha.pdf · ${source}` }],
    );
    const { rows, power } = table(docWith(piece("a")), facts, { name: "Cocina" });
    expect(power).toEqual({ watts: 0, counted: 0, missing: 1 });
    expect(rowNotes(rows[0]!)).toContain("La ficha no dice si la potencia es eléctrica o del gas");
  });

  it("suma si la ficha dice que es eléctrica, y no lee miles en inglés como decimales", () => {
    const of = (text: string) => {
      const facts = readNeeds(text).map(({ type, spec, source }) => ({
        type,
        spec: spec ?? "",
        source,
      }));
      return table(docWith(piece("a")), facts).power;
    };
    expect(of("Potencia eléctrica: 9,5 kW").watts).toBe(9500);
    expect(of("Connected load: 1,500 W")).toEqual({ watts: 0, counted: 0, missing: 1 });
  });

  it("cuenta por unidad, y lo que no lleva electricidad no falta", () => {
    expect(
      table(docWith(piece("a"), piece("b")), [fact("power", "1,5 kW"), fact("none", "gas")]).power,
    ).toEqual({
      watts: 3000,
      counted: 2,
      missing: 0,
    });
    expect(table(docWith(piece("a")), [fact("none", "power")]).power.missing).toBe(0);
    expect(powerText({ watts: 12_300, counted: 2, missing: 1 })).toBe(
      "Potencia eléctrica conocida: 12,3 kW, de 2 equipos. Falta la de 1 equipo.",
    );
  });

  it("en las fichas de la librería, cada potencia sumada está escrita tal cual en su ficha", () => {
    for (const sheet of SHEETS) {
      const facts = factsOfSheet(sheet);
      const { power } = table(docWith(piece("a")), facts);
      if (power.counted === 0) continue;
      const text = sheet.needs.map(({ spec }) => spec).join(" ");
      const kilo = String(power.watts / 1000).replace(".", ",");
      expect(
        text.includes(`${kilo} kW`) ||
          text.includes(`${power.watts} W`) ||
          text.includes(`${kilo.includes(",") ? kilo : `${kilo},0`} kW`),
        `${sheet.model}: ${power.watts}`,
      ).toBe(true);
    }
  });
});
