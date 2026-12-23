import type { WallShape } from "./attach.ts";
import type { Doc } from "./doc.ts";
import { fail, type PlanNotice } from "./errors.ts";

/** Contexto de una aplicación: documento de trabajo (mutable) y tolerancia. */
export interface Ctx {
  readonly doc: Doc;
  readonly tol: number;
  /** Muros antes de la primera operación de muro sin asentar (ver `settleAttachments`). */
  wallsBefore?: ReadonlyMap<string, WallShape> | undefined;
  /** Piezas que se soltaron de su apoyo en este lote. */
  readonly detached: Set<string>;
  /** Lo demás que hay que avisar de este lote. */
  readonly notices: PlanNotice[];
}

/**
 * Valida una entidad con su esquema de `ops-schema`. Cualquier fallo de
 * validación se convierte en INVALID_ENTITY con la explicación del esquema.
 */
export function parseEntity<T>(
  schema: { parse(value: unknown): T },
  value: unknown,
  label: string,
): T {
  try {
    return schema.parse(value);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw fail("INVALID_ENTITY", `El ${label} no es válido: ${summarize(detail)}`);
  }
}

function summarize(detail: string): string {
  try {
    const issues = JSON.parse(detail) as Array<{ path?: unknown[]; message?: string }>;
    return issues
      .map((issue) => `${(issue.path ?? []).join(".") || "valor"}: ${issue.message ?? "inválido"}`)
      .join("; ");
  } catch {
    return detail;
  }
}

/** Copia un objeto quitando las claves con valor `undefined`. */
export function omitUndefined<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = item;
  }
  return out as T;
}

/** Aplica un parche: `undefined` no cambia nada y `null` borra el campo. */
export function patched<T extends object>(current: T, patch: object): Record<string, unknown> {
  const out = { ...current } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Comparador de texto por código de carácter (determinista, sin locale). */
export function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Redondeo para mensajes (0,01 mm). */
export const round = (value: number): number => Math.round(value * 100) / 100;
