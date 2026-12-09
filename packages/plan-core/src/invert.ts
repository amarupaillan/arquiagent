import type { Op } from "@arquiagent/ops-schema";

import { apply, type ApplyOptions } from "./apply.ts";
import { canonicalJson, type Doc } from "./doc.ts";
import { type Result } from "./errors.ts";
import {
  createUndoToken,
  ENTITY_COLLECTIONS,
  type EntityCollection,
  fingerprintOf,
  type SnapshotEntry,
  type UndoToken,
} from "./undo.ts";

/**
 * Calcula el token de deshacer de `ops` aplicadas sobre `before`.
 *
 * Mecanismo: snapshot por id. Se aplican `ops` y se compara cada entidad de
 * `before` con la de `apply(before, ops)`. Cada entidad que cambió (por snap, por
 * arrastre, por referencia o por borrado/creación) guarda su estado previo exacto.
 * El token también guarda el estado previo de `seq` y la huella del documento
 * posterior. `apply(after, token)` escribe esos estados tal cual; no genera ni
 * ejecuta operaciones, así que no dispara snap ni validación.
 *
 * Devuelve error si `ops` no se pueden aplicar sobre `before`.
 */
export function invert(before: Doc, ops: readonly Op[], options?: ApplyOptions): Result<UndoToken> {
  const applied = apply(before, ops, options);
  if (!applied.ok) return { ok: false, error: applied.error };
  const after = applied.value;

  const entries: SnapshotEntry[] = [];
  for (const collection of ENTITY_COLLECTIONS) {
    const beforeRecord = before[collection] as Record<string, unknown>;
    const afterRecord = after[collection] as Record<string, unknown>;
    const ids = [...new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)])].sort();
    for (const id of ids) {
      const previous = Object.hasOwn(beforeRecord, id) ? beforeRecord[id] : undefined;
      const current = Object.hasOwn(afterRecord, id) ? afterRecord[id] : undefined;
      // Se compara también la serialización JSON: detecta reordenamiento de claves internas,
      // que la forma canónica ignora y que sí cambia `JSON.stringify`.
      if (
        canonicalJson(previous) !== canonicalJson(current) ||
        JSON.stringify(previous) !== JSON.stringify(current)
      ) {
        entries.push({
          collection,
          id,
          value: previous === undefined ? undefined : structuredClone(previous),
        });
      }
    }
  }

  const seqChanged = canonicalJson(before.seq ?? null) !== canonicalJson(after.seq ?? null);
  return {
    ok: true,
    value: createUndoToken({
      fingerprint: fingerprintOf(after),
      entries,
      seqBefore: before.seq === undefined ? undefined : structuredClone(before.seq),
      seqChanged,
      topKeys: Object.keys(before),
      keyOrder: Object.fromEntries(
        ENTITY_COLLECTIONS.map((collection) => [collection, Object.keys(before[collection])]),
      ) as Record<EntityCollection, string[]>,
    }),
  };
}
