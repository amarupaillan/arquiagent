import { z } from "zod";

import { GOAL, type GoalItem, goalOf } from "./goal.ts";
import { kindOf, plain } from "./kinds.ts";
import { NEEDS } from "./portal/needs.ts";
import list from "./sheets.json" with { type: "json" };
import { publicUrl } from "./sites.ts";
import { FAMILIES, type Product } from "./types.ts";

/**
 * Las fichas de los equipos más usados, leídas de páginas públicas. `sheets.json` es la fuente: cada
 * dato va con la frase de donde salió, y lo que la ficha no dice no está. La guarda en la librería
 * `sheet-store.ts`.
 */
const Text = z.string().trim().min(1).max(300);
const Side = z.number().int().min(1).max(15_000);

const Sheet = z
  .strictObject({
    brand: Text,
    model: Text,
    /** La página que se leyó. null: ninguna se pudo leer, y el equipo queda sin datos. */
    source: z.url().nullable(),
    /** De quién es esa página. Solo la del fabricante certifica el producto. */
    from: z.enum(["manufacturer", "dealer"]).nullable(),
    checked: z.iso.date(),
    dims: z.strictObject({ w: Side, d: Side, h: Side, quote: Text }).nullable(),
    weight: z.strictObject({ kg: z.number().positive().max(20_000), quote: Text }).nullable(),
    needs: z.array(
      z.strictObject({ type: z.enum(NEEDS), spec: z.string().min(1).max(120), quote: Text }),
    ),
    /** Lo que este equipo no lleva. */
    none: z.array(z.enum(NEEDS)),
    /** La página donde se ve su foto. No se guarda la foto: falta permiso. */
    photo: z.url().nullable(),
    /** Qué falta o qué hay que revisar. */
    note: z.string().max(400),
    /** Cuando el tipo de la lista haría que la maqueta lo dibuje como otra cosa. */
    label: Text.optional(),
    category: Text.optional(),
    family: z.enum(FAMILIES).optional(),
    mount: z.enum(["floor", "counter", "wall", "ceiling"]).nullable().optional(),
  })
  .refine(
    ({ source, from }) => (source === null) === (from === null),
    "falta de quién es la página",
  )
  .refine(
    ({ source, dims, weight, needs }) =>
      source !== null || (dims === null && weight === null && needs.length === 0),
    "un dato sin página",
  );
export type Sheet = z.infer<typeof Sheet>;
export const SHEETS: readonly Sheet[] = z.array(Sheet).parse(list);

/** Un dato de la ficha, como se guarda en `catalog_item.requirements`. */
export interface SheetFact {
  type: (typeof NEEDS)[number] | "weight" | "none" | "note" | "photo";
  spec: string;
  source: string;
}

/** Todo lo que la ficha dice y no tiene columna propia. */
export function factsOfSheet(sheet: Sheet): SheetFact[] {
  const { source, checked, weight, needs, none, note, photo } = sheet;
  const from = (quote?: string): string =>
    [source ?? "sin ficha", ...(quote ? [quote] : []), `revisado el ${checked}`].join(" · ");
  return [
    ...needs.map(({ type, spec, quote }) => ({ type, spec, source: from(quote) })),
    ...none.map((type) => ({ type: "none" as const, spec: type, source: from() })),
    ...(weight
      ? [{ type: "weight" as const, spec: kilos(weight.kg), source: from(weight.quote) }]
      : []),
    ...(photo ? [{ type: "photo" as const, spec: photo, source: from() }] : []),
    ...(note ? [{ type: "note" as const, spec: note, source: from() }] : []),
  ];
}
const kilos = (kg: number): string => `${String(kg).replace(".", ",")} kg`;

export interface SheetRow {
  name: string;
  category: string;
  family: (typeof FAMILIES)[number];
  mount: "floor" | "counter" | "wall" | "ceiling" | null;
  brand: string;
  model: string;
  dims_mm: { w: number; d: number; h: number } | null;
  dims_source: string | null;
  requirements: SheetFact[];
  source_url: string | null;
  source_key: string;
}

const MAX_NAME = 120;
const pages = new Map<string, number>();
for (const { source } of SHEETS) if (source) pages.set(source, (pages.get(source) ?? 0) + 1);

/** El producto de la librería que sale de una ficha. */
export function rowOf(item: GoalItem, sheet: Sheet): SheetRow {
  const label = sheet.label ?? item.type;
  const kind = kindOf(label);
  const page = publicUrl(sheet.source ?? item.source ?? "")?.href ?? null;
  const { dims } = sheet;
  return {
    name: `${label} ${item.model}`.slice(0, MAX_NAME),
    category: sheet.category ?? kind?.category ?? label.toLowerCase(),
    family: sheet.family ?? "equipment",
    mount: sheet.mount === undefined ? (kind?.mount ?? null) : sheet.mount,
    brand: item.brand,
    model: item.model,
    dims_mm: dims && { w: dims.w, d: dims.d, h: dims.h },
    dims_source: dims?.quote ?? null,
    requirements: factsOfSheet(sheet),
    source_url: page,
    source_key: keyOfSheet(sheet, page),
  };
}

/**
 * La página del fabricante es la misma identidad que usa el buscador: guardarlo después desde ahí no lo
 * repite. De otra página no sale un producto certificado. Ver `tagFor`.
 */
function keyOfSheet({ from, source, brand, model }: Sheet, page: string | null): string {
  const code = plain(`${brand} ${model}`).replaceAll(" ", "-");
  if (from !== "manufacturer" || !page || !source) return `sheet:${code}`;
  return (pages.get(source) ?? 0) > 1 ? `web:${page}#${code}` : `web:${page}`;
}

/** La ficha de cada equipo de la meta, en el mismo orden. */
export const sheetOf = ({ brand, model }: Pick<GoalItem, "brand" | "model">): Sheet | undefined =>
  SHEETS.find((sheet) => sheet.brand === brand && sheet.model === model);

export const ROWS: ReadonlyArray<{ item: GoalItem; row: SheetRow }> = GOAL.flatMap((item) => {
  const sheet = sheetOf(item);
  return sheet ? [{ item, row: rowOf(item, sheet) }] : [];
});

export interface Pending {
  /** No están en la librería. */
  fresh: SheetRow[];
  /** Están sin confirmar, y la ficha trae algo que les falta. */
  lacking: Array<{ id: string; row: SheetRow; dims: boolean; facts: boolean }>;
}

/** Lo que falta para que la librería tenga todas las fichas. */
export function pendingOf(
  products: readonly Product[],
  sheets: ReadonlyArray<{ item: GoalItem; row: SheetRow }> = ROWS,
): Pending {
  const known = new Map(products.map((product) => [product.id, product]));
  const { rows } = goalOf(
    products,
    undefined,
    sheets.map(({ item }) => item),
  );
  const pending: Pending = { fresh: [], lacking: [] };
  for (const [i, { row }] of sheets.entries()) {
    const product = known.get(rows[i]?.product ?? "");
    if (!product) {
      pending.fresh.push(row);
      continue;
    }
    if (product.confirmed) continue;
    const dims = product.dims === null && row.dims_mm !== null;
    const facts = (product.facts ?? []).length === 0 && row.requirements.length > 0;
    if (dims || facts) pending.lacking.push({ id: product.id, row, dims, facts });
  }
  return pending;
}
