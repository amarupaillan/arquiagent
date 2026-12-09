import type { Op } from "@arquiagent/ops-schema";

import { type Counters, COUNTER_PREFIXES } from "./doc.ts";

/**
 * Operación INTERNA de plan-core: restaura el contador de ids completo (o su
 * ausencia, con `counters: null`). La emite solo `invert`. No pertenece al
 * contrato de A3, no está en `@arquiagent/ops-schema`, no la ve la IA y `apply`
 * la rechaza. Solo la acepta `applyInternal`. Ver packages/plan-core/README.md.
 */
export interface SeqRestoreOp {
  readonly op: "seq.restore";
  readonly counters: Counters | null;
}

/** Operaciones que aplica el motor interno: las públicas de A3 más la de restauración. */
export type InternalOp = Op | SeqRestoreOp;

const MAX_COUNTER = 1_000_000_000;

/** Valida una `seq.restore`. Devuelve el motivo del rechazo o `undefined` si es válida. */
export function checkSeqRestore(raw: { counters?: unknown }): string | undefined {
  const counters = raw.counters;
  if (counters === null) return undefined;
  if (typeof counters !== "object" || Array.isArray(counters)) {
    return "counters debe ser null o un objeto de contadores";
  }
  for (const [key, value] of Object.entries(counters)) {
    if (!(COUNTER_PREFIXES as readonly string[]).includes(key)) {
      return `prefijo de contador desconocido: ${key}`;
    }
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_COUNTER) {
      return `valor de contador inválido para ${key}`;
    }
  }
  return undefined;
}
