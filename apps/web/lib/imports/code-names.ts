import { z } from "zod";

import type { ImportPiece, LooseText } from "./contract";

/**
 * Un código de la oficina como lo escribe el lector del plano: zona, número y a veces una letra
 * ("K23"), o el número solo ("10") si la oficina no usa zonas.
 */
export const PLAN_CODE = /^[A-Z]{0,2}\d{1,3}[a-z]?$/;

const read = {
  items: z
    .array(z.strictObject({ code: z.string().min(1).max(8), name: z.string().min(1).max(120) }))
    .max(2_000),
  /** Códigos que salen con dos nombres distintos: no se elige por la persona. */
  unclear: z.array(z.string().min(1).max(8)).max(2_000),
};
const Millimetres = z.number().int().min(20).max(15_000);
/** Lo demás que dice la ficha de un código. null: no lo dice, o se contradice entre dos filas. */
export const SheetDetail = z.strictObject({
  code: z.string().min(1).max(8),
  brand: z.string().min(1).max(60).nullable(),
  model: z.string().min(1).max(60).nullable(),
  quantity: z.number().int().nonnegative().nullable(),
  /** Las medidas como están escritas, para mostrarlas. */
  size: z.string().min(1).max(60).nullable(),
  /** Solo si la ficha dice en qué unidad van. */
  mm: z.strictObject({ w: Millimetres, d: Millimetres, h: Millimetres.nullable() }).nullable(),
});
export type SheetDetail = z.infer<typeof SheetDetail>;

/** El listado que dice qué es cada código. */
export const CodeList = z.strictObject({
  ...read,
  /** No se sabe qué columna trae el nombre: lo que daría cada una, para que la persona elija. */
  columns: z
    .array(z.strictObject({ title: z.string().max(60), ...read }))
    .max(8)
    .default([]),
  /** Marca, modelo, cantidad y medidas, si es la ficha completa. */
  details: z.array(SheetDetail).max(2_000).default([]),
  /** Lo leyó la IA de una foto: hay que revisarlo. */
  photo: z.boolean().default(false),
});
export type CodeList = z.infer<typeof CodeList>;

/** "K-023 A" → "K23a"; "023" → "23". null: no es un código. */
export function tidyCode(text: string): string | null {
  const found = /^([A-Z]{0,2}|[a-z]{1,2})[ .-]?0*(\d{1,3}) ?([a-zA-Z]?)$/.exec(text.trim());
  return found
    ? `${(found[1] ?? "").toUpperCase()}${found[2]}${(found[3] ?? "").toLowerCase()}`
    : null;
}

export const codesOf = ({ kind, clues }: ImportPiece): string[] =>
  kind === "equipment" ? clues.filter((clue) => PLAN_CODE.test(clue)) : [];

/** El renglón del listado para un código. Uno sin letra ("23") vale para todas las zonas. */
export function rowFor(code: string, list: CodeList): { code: string; name: string } | undefined {
  const bare = code.replace(/^[A-Z]+/, "");
  if (list.unclear.includes(code)) return undefined;
  return (
    list.items.find((item) => item.code === code) ?? list.items.find((item) => item.code === bare)
  );
}
/** El listado con la columna que eligió la persona. */
export const withColumn = (list: CodeList, index: number): CodeList => ({
  items: list.columns[index]?.items ?? [],
  unclear: list.columns[index]?.unclear ?? [],
  columns: [],
  details: list.details,
  photo: list.photo,
});
export const listedName = (code: string, list: CodeList | null): string | null =>
  (list && rowFor(code, list)?.name) ?? null;

export interface Listed {
  /** Los equipos que el listado dice qué son. */
  names: Array<{ id: string; name: string }>;
  /** Códigos del plano que el listado no trae. */
  missing: string[];
  /** Códigos del listado que no están en el plano. */
  unused: string[];
}

/** Cruza el listado con el plano. Con varios códigos juntos, el nombre se pone si se saben todos. */
export function matchList(
  pieces: readonly ImportPiece[],
  questions: readonly LooseText[],
  list: CodeList,
): Listed {
  const used = new Set<string>();
  const missing = new Set<string>();
  const look = (code: string): string | null => {
    const row = rowFor(code, list);
    if (row) used.add(row.code);
    else missing.add(code);
    return row?.name ?? null;
  };
  const names = pieces.flatMap((piece) => {
    const codes = codesOf(piece);
    const found = codes.map(look);
    if (codes.length === 0 || found.includes(null)) return [];
    return [{ id: piece.id, name: [...new Set(found)].join(" + ").slice(0, 120).trim() }];
  });
  for (const { kind, subject } of questions) if (kind === "code") look(subject);
  return {
    names,
    missing: [...missing].filter((code) => !list.unclear.includes(code)),
    unused: list.items.flatMap(({ code }) => (used.has(code) ? [] : [code])),
  };
}
