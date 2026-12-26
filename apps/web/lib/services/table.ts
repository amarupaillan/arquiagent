import { classifyEquipment, type Doc, type EquipmentKind } from "@arquiagent/plan-core";

import type { NeedType } from "../library/portal/needs";
import { type CatalogEntry, type Item, itemsOf, resizedFrom } from "../quote/lines";

/** Las columnas del cuadro, en el orden en que se muestran. */
export const SERVICES = [
  ["power", "Electricidad"],
  ["gas", "Gas"],
  ["water_cold", "Agua fría"],
  ["water_hot", "Agua caliente"],
  ["drain", "Desagüe"],
  ["exhaust", "Extracción"],
] as const satisfies ReadonlyArray<readonly [NeedType, string]>;

/** Un dato de la ficha, con la página y la frase de donde salió. null: nadie anotó de dónde. */
export interface Fact {
  type: string;
  spec: string;
  source: string | null;
}

/** Lo que el cuadro usa de un producto de la librería. */
export interface ServiceProduct extends Pick<CatalogEntry, "name" | "brand" | "model" | "dims"> {
  /** La página de su ficha. */
  url: string | null;
  confirmed: boolean;
  facts: readonly Fact[];
}
export type ServiceCatalog = ReadonlyMap<string, ServiceProduct>;

/**
 * Qué se sabe de un servicio. `needs`: lo dice la ficha. `none`: la ficha dice que no lleva.
 * `unknown`: no hay dato, y no se supone ninguno.
 */
export type Cell = { state: "needs" | "none"; facts: readonly Fact[] } | { state: "unknown" };

export interface ServiceRow {
  key: string;
  quantity: number;
  name: string;
  /** Marca y modelo. Vacío si la pieza no viene de la librería. */
  maker: string;
  /** Medidas y forma de la pieza en el plano. */
  detail: string;
  url: string | null;
  /**
   * `none`: la pieza no viene de la librería. `empty`: su ficha no trae conexiones. `made`: mesón o
   * repisa que se fabrica, sin ficha que buscar.
   */
  sheet: "none" | "empty" | "read" | "made";
  /** Nadie confirmó la ficha. */
  unconfirmed: boolean;
  /** En el plano no mide lo que dice la ficha: puede ser otro modelo. */
  resized: boolean;
  /** Su potencia puede ser la del quemador: la ficha no dice que sea eléctrica. */
  burner: boolean;
  cells: Record<NeedType, Cell>;
  /** Avisos de quien leyó la ficha. */
  notes: readonly string[];
}

export interface ServiceTable {
  /** Equipos nuevos. Primero los que tienen ficha. */
  rows: ServiceRow[];
  /** Lo que ya está en el local: sus conexiones se revisan ahí. Lo que se retira no aparece. */
  existing: ServiceRow[];
  power: PowerSum;
}

export interface PowerSum {
  watts: number;
  /**
   * Unidades que suman, y unidades cuya potencia no se sabe. No cuentan las que no llevan ni los
   * mesones y repisas que se fabrican.
   */
  counted: number;
  missing: number;
}

export function servicesOf(doc: Doc, catalog: ServiceCatalog): ServiceTable {
  // Mesones de obra, ductos y zócalos no llevan conexiones propias.
  const items = itemsOf(doc).filter(({ id }) => doc.equipment[id] !== undefined);
  const table = (stays: Item["stays"]) =>
    rowsOf(
      doc,
      items.filter((item) => item.stays === stays),
      catalog,
    );
  const rows = table(null);
  return {
    rows,
    existing: table("existing"),
    power: powerOf(rows),
  };
}

const RANK = { read: 0, empty: 1, none: 2, made: 3 } as const;
const PASSIVE: ReadonlySet<EquipmentKind> = new Set<EquipmentKind>([
  "counter",
  "wall_shelf",
  "shelving",
]);

function rowsOf(doc: Doc, items: readonly Item[], catalog: ServiceCatalog): ServiceRow[] {
  const rows = new Map<string, ServiceRow>();
  for (const item of items) {
    const row = rows.get(item.key);
    if (row) row.quantity += 1;
    else rows.set(item.key, rowOf(doc, item, catalog.get(item.catalogId ?? "")));
  }
  return [...rows.values()].sort(
    (a, b) =>
      RANK[a.sheet] - RANK[b.sheet] ||
      a.name.localeCompare(b.name, "es") ||
      a.key.localeCompare(b.key),
  );
}

function rowOf(doc: Doc, item: Item, product: ServiceProduct | undefined): ServiceRow {
  const piece = doc.equipment[item.id];
  const made = item.catalogId === null && piece && PASSIVE.has(classifyEquipment(piece));
  const facts = product?.facts ?? [];
  const cells = Object.fromEntries(SERVICES.map(([type]) => [type, cellOf(facts, type)])) as Record<
    NeedType,
    Cell
  >;
  const said = Object.values(cells).some(({ state }) => state !== "unknown");
  return {
    key: item.key,
    quantity: 1,
    name: product?.name ?? item.name,
    maker: [product?.brand, product?.model].filter(Boolean).join(" "),
    detail: item.detail,
    url: product?.url ?? null,
    sheet: made ? "made" : !product ? "none" : said ? "read" : "empty",
    unconfirmed: said && product?.confirmed === false,
    resized: said && resizedFrom(product, item),
    burner: ratedOf(cells.power).some((fact) => !isElectrical(fact, cells.gas)),
    cells,
    notes: said ? facts.filter(({ type }) => type === "note").map(({ spec }) => spec) : [],
  };
}

function cellOf(facts: readonly Fact[], type: NeedType): Cell {
  const said = facts.filter((fact) => fact.type === type);
  if (said.length > 0) return { state: "needs", facts: said };
  const none = facts.filter((fact) => fact.type === "none" && fact.spec === type);
  return none.length > 0 ? { state: "none", facts: none } : { state: "unknown" };
}

/** Suma solo lo que se sabe sin elegir por nadie. No es el cálculo del empalme. */
function powerOf(rows: readonly ServiceRow[]): PowerSum {
  const sum = { watts: 0, counted: 0, missing: 0 };
  for (const { cells, quantity, sheet } of rows) {
    if (sheet === "made" || cells.power.state === "none") continue;
    const watts = wattsOf(cells);
    if (watts === null) sum.missing += quantity;
    else {
      sum.counted += quantity;
      sum.watts += watts * quantity;
    }
  }
  return sum;
}

const RATING = /\d\s*(?:k?w|hp)(?![a-z])/gi;
/** "10,8 kW", y después nada, un detalle o "en total". Así no pasa "1500 W por zona" ni "1500 W x 2". */
const ONE_RATING = /^(\d+)(?:[.,](\d+))?\s*(k?)w\s*(?:$|[;(]|en total\b)/i;
const SEVERAL = /(?:\bx|×|\*)\s*\d|\d\s*(?:x\b|×)|\b(?:por|cada|per|each)\b|c\/u/i;
/** Palabras con que una ficha deja claro que habla de electricidad. */
const ELECTRICAL = /el[eé]ctric|connected load|volt|\d\s*v(?![a-z])/i;
/** Lo que se enciende es un quemador: ahí "eléctrico" habla de la chispa y no de la potencia. */
const IGNITION = /encendid|ignici[oó]n|ignition|chispa|spark|piloto|pilot\b/i;

const ratedOf = (power: Cell): readonly Fact[] =>
  power.state === "needs" ? power.facts.filter(({ spec }) => spec.match(RATING) !== null) : [];

function isElectrical({ spec, source }: Fact, gas: Cell): boolean {
  const said = `${spec} ${source ?? ""}`;
  return gas.state === "none" || (ELECTRICAL.test(said) && !IGNITION.test(said));
}

/** La potencia, si la ficha da una sola y es eléctrica. Lo que tiene dos lecturas no se suma. */
function wattsOf({ power, gas }: ServiceRow["cells"]): number | null {
  const rated = ratedOf(power);
  const [only] = rated;
  if (!only || rated.length > 1 || gas.state === "needs" || !isElectrical(only, gas)) return null;
  const spec = only.spec.trim();
  const [, whole, part = "", kilo] = ONE_RATING.exec(spec) ?? [];
  // Tres cifras después del punto o la coma pueden ser miles: "1,500 W" son 1500 W en inglés.
  if (whole === undefined || part.length === 3) return null;
  if (spec.match(RATING)?.length !== 1 || SEVERAL.test(spec)) return null;
  return Math.round(Number(`${whole}.${part || "0"}`) * (kilo ? 1000 : 1));
}
