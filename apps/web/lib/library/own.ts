import "server-only";

import { createHash } from "node:crypto";

import type { Op } from "@arquiagent/ops-schema";
import { classifyEquipment, type Doc } from "@arquiagent/plan-core";

import { CAN_DRAW } from "../auth/roles";
import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import type { Db } from "../plans/store";
import { brandIn } from "./brands";
import {
  componentText,
  dimsOf,
  hasParts,
  isBase,
  type Made,
  mountOf,
  nameOfMade,
  withoutDetail,
} from "./component";
import { MAX_CATEGORY } from "./place";
import { OWN_KEY } from "./tags";

/** La huella de un componente. Es única por organización: guardarlo dos veces a la vez deja uno. */
export const componentKey = (piece: Made): string =>
  OWN_KEY + createHash("sha256").update(componentText(piece)).digest("hex");

/** La base todavía no tiene las columnas nuevas (`42703`), o la API no las conoce (`PGRST204`). */
export const lacksColumns = (error: { code?: string } | null): boolean =>
  error?.code === "42703" || error?.code === "PGRST204";

/**
 * Las piezas que esta propuesta hizo de cero o cambió, una por componente. No cuentan los productos de
 * verdad, lo que solo se movió, una genérica tal cual, ni lo que se puso desde la librería sin tocarlo.
 */
export function newComponents(before: Doc, after: Doc, ops: readonly Op[]): Map<string, Made> {
  const found = new Map<string, Made>();
  for (const piece of Object.values(after.equipment)) {
    if (piece.catalog_id !== undefined || piece.state === "demolish") continue;
    if (classifyEquipment(piece) === "unknown" && !hasParts(piece)) continue;
    // "Horno Rational" leído de un plano no es un componente propio: falta traer el original.
    if (brandIn(piece.label) !== null) continue;
    // Dejada en blanco y sin nada puesto todavía no es una pieza.
    if (piece.build?.blank && Object.keys(piece.component?.parts ?? {}).length === 0) continue;
    const key = componentKey(piece);
    const old = Object.hasOwn(before.equipment, piece.id) ? before.equipment[piece.id] : undefined;
    // De una copia recién hecha, lo de antes era el producto de marca y no estaba guardado como propio.
    if (old && old.catalog_id === undefined && componentKey(old) === key) continue;
    if (isBase(piece) || (!old && untouched(piece.id, key, ops))) continue;
    found.set(key, piece);
  }
  return found;
}

/** Salió de la librería y quedó igual a como se puso. */
const untouched = (id: string, key: string, ops: readonly Op[]): boolean =>
  ops.some(
    (op) =>
      op.op === "equipment.place" &&
      op.id === id &&
      op.library_id !== undefined &&
      op.footprint !== undefined &&
      componentKey({ ...op, footprint: op.footprint }) === key,
  );

/**
 * Guarda en la librería lo que nació con una propuesta aceptada. Cada variante es un producto nuevo: la
 * anterior puede estar en otro plano y no se toca. Nunca lanza: el plano ya se aceptó y eso manda.
 */
export async function keepComponents(
  db: Db,
  member: Member,
  made: { before: Doc; after: Doc; ops: readonly Op[]; tag: "own" | "ai" },
): Promise<void> {
  try {
    if (!CAN_DRAW.includes(member.role)) return;
    const pieces = newComponents(made.before, made.after, made.ops);
    if (pieces.size === 0) return;
    const { data, error } = await db
      .from("catalog_item")
      .select("source_key")
      .eq("org_id", member.orgId)
      .in("source_key", [...pieces.keys()]);
    if (error) return failed(error.code);
    const saved = new Set(data.map((row) => row.source_key));
    for (const [key, piece] of pieces) {
      if (saved.has(key)) continue;
      const code = await insert(db, member, key, piece, made.tag);
      if (code === null || code === "23505") continue;
      return failed(code);
    }
  } catch (error) {
    failed(error instanceof Error ? error.name : "desconocido");
  }
}

function failed(code: string): void {
  const event = lacksColumns({ code }) ? "library_not_migrated" : "library_keep_failed";
  console.error(JSON.stringify({ event, code }));
}

/** El código del error, o null si quedó. */
async function insert(
  db: Db,
  member: Member,
  key: string,
  piece: Made,
  tag: "own" | "ai",
): Promise<string | null> {
  const { error } = await db.from("catalog_item").insert({
    org_id: member.orgId,
    name: nameOfMade(piece),
    category: (piece.category ?? withoutDetail(piece.label)).toLowerCase().slice(0, MAX_CATEGORY),
    family: "equipment",
    mount: mountOf(piece),
    dims_mm: { ...dimsOf(piece) },
    source_key: key,
    tag,
    build: (piece.build ?? null) as Json,
    component: (piece.component ?? null) as unknown as Json,
  });
  return error?.code ?? null;
}
