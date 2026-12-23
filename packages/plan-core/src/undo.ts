import { canonicalJson, cloneDoc, type Doc, ENTITY_COLLECTIONS } from "./doc.ts";
import { ok, type Result } from "./errors.ts";

/** Registros que un token restaura clave por clave (`seq` y `level` aparte). */
export const SNAPSHOT_RECORDS = [
  ...ENTITY_COLLECTIONS,
  "facts",
  "finishes",
  "zones",
  "lights",
] as const;
export type SnapshotRecord = (typeof SNAPSHOT_RECORDS)[number];

/** Estado previo de una entidad afectada. `value` ausente = la entidad no existía antes. */
export interface SnapshotEntry {
  readonly collection: SnapshotRecord;
  readonly id: string;
  readonly value: unknown;
}

/** Contenido real del token. Solo lo construye `createUndoToken` dentro de plan-core. */
interface UndoPayload {
  /** Huella canónica del documento posterior (incluido `seq`). Ata el token a ese estado. */
  readonly fingerprint: string;
  readonly entries: readonly SnapshotEntry[];
  readonly levelBefore: Doc["level"];
  /** `undefined` si `seq` estaba ausente antes de aplicar. */
  readonly seqBefore: unknown;
  readonly seqChanged: boolean;
  /** Orden original de las claves de primer nivel del documento. */
  readonly topKeys: readonly string[];
  /** Orden original de las claves (ids) de cada colección de entidades. */
  readonly keyOrder: Readonly<Record<SnapshotRecord, readonly string[]>>;
}

// Brand nominal de tipo: `declare const` no existe en runtime. Solo distingue el tipo en
// TypeScript; el token real es un objeto congelado indexado en un WeakMap (ver createUndoToken).
declare const UNDO_BRAND: unique symbol;

/**
 * Token opaco de deshacer. No es una operación de A3 ni tiene forma JSON: es un
 * valor local de plan-core que guarda el estado previo de lo que cambió. Solo lo
 * produce `invert` y solo `apply(doc, token)` lo consume. No tiene constructor
 * público y su contenido no se puede leer ni serializar.
 */
export type UndoToken = { readonly [UNDO_BRAND]: true };

const PAYLOADS = new WeakMap<object, UndoPayload>();

/** Crea un token. Función interna: la llama solo `invert`. */
export function createUndoToken(payload: UndoPayload): UndoToken {
  const token = Object.freeze({}) as UndoToken;
  PAYLOADS.set(token, payload);
  return token;
}

/** Huella que debe coincidir con el documento al deshacer. */
export const fingerprintOf = (doc: Doc): string => canonicalJson(doc);

export function isUndoToken(value: unknown): value is UndoToken {
  return typeof value === "object" && value !== null && PAYLOADS.has(value);
}

/**
 * Restaura el estado previo escribiendo las entidades afectadas tal cual estaban
 * (snapshot). No pasa por operaciones: no dispara snap, no vuelve a validar y
 * restaura incluso entidades que hoy no serían válidas por sí solas (p. ej. una
 * cota de extremos iguales que venía en el documento de partida).
 *
 * Regla de ligadura: el documento debe ser exactamente el posterior que vio
 * `invert`. Si no coincide, falla con UNDO_STALE y no toca nada.
 */
export function restoreUndo(doc: Doc, token: UndoToken): Result<Doc> {
  const payload = PAYLOADS.get(token);
  if (payload === undefined) {
    return {
      ok: false,
      error: { code: "INVALID_OP", message: "Token de deshacer no reconocido." },
    };
  }
  if (fingerprintOf(doc) !== payload.fingerprint) {
    return {
      ok: false,
      error: {
        code: "UNDO_STALE",
        message:
          "El documento no es el que quedó tras la operación: no se puede deshacer sobre otro estado.",
      },
    };
  }
  const work = cloneDoc(doc);
  const bag = work as unknown as Record<SnapshotRecord | "seq", unknown>;
  for (const entry of payload.entries) {
    // Se borró la última de una colección que solo está cuando tiene algo.
    const record = (bag[entry.collection] ??= {}) as Record<string, unknown>;
    if (entry.value === undefined) {
      delete record[entry.id];
    } else {
      record[entry.id] = structuredClone(entry.value);
    }
  }
  work.level = structuredClone(payload.levelBefore);
  if (payload.seqChanged) {
    if (payload.seqBefore === undefined) {
      delete work.seq;
    } else {
      work.seq = structuredClone(payload.seqBefore) as Doc["seq"];
    }
  }
  // Reconstruye el orden de claves original (JSON.stringify depende de él). Una
  // entidad reinsertada no vuelve al final del objeto. Lo que el documento original no tenía
  // (`seq`, o las colecciones de la versión 2 en un plano antiguo) se quita.
  return ok(reorder(work, payload.topKeys, payload.keyOrder));
}

function reorder(
  work: Doc,
  topKeys: readonly string[],
  keyOrder: Readonly<Record<SnapshotRecord, readonly string[]>>,
): Doc {
  const source = work as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of topKeys) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (isCollection(key)) {
      out[key] = orderRecord(value as Record<string, unknown>, keyOrder[key]);
    } else {
      out[key] = value;
    }
  }
  return out as unknown as Doc;
}

function orderRecord(
  record: Record<string, unknown>,
  order: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const id of order) {
    if (Object.hasOwn(record, id)) out[id] = record[id];
  }
  for (const id of Object.keys(record)) {
    if (!Object.hasOwn(out, id)) out[id] = record[id];
  }
  return out;
}

function isCollection(key: string): key is SnapshotRecord {
  return (SNAPSHOT_RECORDS as readonly string[]).includes(key);
}
