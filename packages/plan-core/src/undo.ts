import { canonicalJson, cloneDoc, type Doc } from "./doc.ts";
import { ok, type Result } from "./errors.ts";

/** Colecciones de entidades que un token puede restaurar (el contador `seq` aparte). */
export const ENTITY_COLLECTIONS = [
  "walls",
  "openings",
  "soffits",
  "equipment",
  "dimensions",
  "notes",
  "underlays",
] as const;
export type EntityCollection = (typeof ENTITY_COLLECTIONS)[number];

/** Estado previo de una entidad afectada. `value` ausente = la entidad no existía antes. */
export interface SnapshotEntry {
  readonly collection: EntityCollection;
  readonly id: string;
  readonly value: unknown;
}

/** Contenido real del token. Solo lo construye `createUndoToken` dentro de plan-core. */
interface UndoPayload {
  /** Huella canónica del documento posterior (incluido `seq`). Ata el token a ese estado. */
  readonly fingerprint: string;
  readonly entries: readonly SnapshotEntry[];
  /** `undefined` si `seq` estaba ausente antes de aplicar. */
  readonly seqBefore: unknown;
  readonly seqChanged: boolean;
}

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
  const bag = work as unknown as Record<EntityCollection | "seq", unknown>;
  for (const entry of payload.entries) {
    const record = bag[entry.collection] as Record<string, unknown>;
    if (entry.value === undefined) {
      delete record[entry.id];
    } else {
      record[entry.id] = structuredClone(entry.value);
    }
  }
  if (payload.seqChanged) {
    if (payload.seqBefore === undefined) {
      delete work.seq;
    } else {
      work.seq = structuredClone(payload.seqBefore) as Doc["seq"];
    }
  }
  return ok(work);
}
