import "server-only";

import type { Member } from "../auth/session";
import { oneAtATime } from "../plans/jobs";
import type { Db } from "../plans/store";
import { isSame } from "./goal";
import { addItem, freshRow } from "./intake/keep";
import { kindOf, plain } from "./kinds";
import { DimsInput, listProducts } from "./store";
import type { Product } from "./types";

/** Lo que dice una fila de una ficha o de un catálogo sobre un equipo. */
export interface EquipmentRow {
  name: string;
  brand: string | null;
  model: string | null;
  /** Milímetros. El alto falta a menudo: sin él no se guardan medidas, y queda anotado. */
  mm: { w: number; d: number; h: number | null } | null;
}
/** De dónde salió: el documento, y no la fila. */
export interface RowSource {
  /** Distingue "mesa de trabajo" de este documento de la de otro. */
  id: string;
  name: string;
}
export interface FromRow {
  product: Product;
  /** false: ya estaba en la librería, y no se le cambió nada. */
  created: boolean;
}

export const MAX_ROWS = 500;

/**
 * Los equipos de una ficha que no están en la librería entran por confirmar, solo con lo que ella dice.
 * Devuelve uno por fila, en el mismo orden; null si la fila no dice qué es. Repetirlo no duplica nada.
 */
export function keepRows(
  db: Db,
  member: Member,
  rows: readonly EquipmentRow[],
  source: RowSource,
): Promise<Array<FromRow | null>> {
  if (rows.length > MAX_ROWS) throw new RangeError(`Son más de ${MAX_ROWS} equipos.`);
  return oneAtATime("libreria:guardar", async () => {
    const known = await listProducts(db, member);
    const ids = new Set(known.map(({ id }) => id));
    const kept: Array<FromRow | null> = [];
    for (const said of rows) {
      const row = tidy(said);
      if (row === null) {
        kept.push(null);
        continue;
      }
      const { brand, model } = row;
      const there = brand && model ? known.find((item) => isSame({ brand, model }, item)) : null;
      const product = there ?? (await addItem(db, member, itemOf(row, source)));
      const created = !ids.has(product.id);
      if (created) {
        ids.add(product.id);
        known.push(product);
      }
      kept.push({ product, created });
    }
    return kept;
  });
}

const MAX_TEXT = 60;
const MAX_NAME = 120;
/** Un guion o un asterisco no es un nombre. */
const cut = (text: string | null, max: number): string | null =>
  text !== null && plain(text) !== "" ? text.trim().slice(0, max).trim() : null;

/** Lo que la base acepta. null: la fila no dice qué es. */
function tidy({ name, brand, model, mm }: EquipmentRow): EquipmentRow | null {
  const [maker, code] = [cut(brand, MAX_TEXT), cut(model, MAX_TEXT)];
  const label = cut(name, MAX_NAME) ?? ([maker, code].filter(Boolean).join(" ") || null);
  if (label === null) return null;
  // De pulgadas a milímetros quedan decimales.
  const size = mm && {
    w: Math.round(mm.w),
    d: Math.round(mm.d),
    h: mm.h === null ? null : Math.round(mm.h),
  };
  return { name: label, brand: maker, model: code, mm: size };
}

function itemOf({ name, brand, model, mm }: EquipmentRow, source: RowSource) {
  const from = `Ficha «${source.name}»`.slice(0, 200);
  const dims = DimsInput.safeParse(mm);
  const base = brand && model ? freshRow({ brand, model, name }) : looseRow(name, brand, model);
  const size = mm ? [mm.w, mm.d, mm.h].filter((side) => side !== null).join(" x ") : "";
  return {
    ...base,
    // Sin marca y modelo no se sabe si dos filas iguales de dos documentos son el mismo equipo.
    source_key:
      brand && model
        ? base.source_key
        : `row:${source.id}:${plain([name, brand, model, size].filter(Boolean).join(" ")).replaceAll(" ", "-")}`,
    ...(dims.success ? { dims_mm: dims.data, dims_source: `${from}: ${size} mm` } : {}),
    requirements:
      mm && !dims.success
        ? [
            {
              type: "note",
              spec: `La ficha dice ${size} mm${mm.h === null ? ", sin el alto" : ": no parece una medida real"}.`,
              source: from,
            },
          ]
        : [],
  };
}

function looseRow(name: string, brand: string | null, model: string | null) {
  const label = [name, model].filter(Boolean).join(" ");
  const kind = kindOf(label);
  return {
    name: label.slice(0, MAX_NAME),
    category: kind?.category ?? "equipo",
    family: kind?.family ?? "equipment",
    mount: kind?.mount ?? null,
    brand,
    model,
    requirements: [],
    source_key: "",
  };
}
