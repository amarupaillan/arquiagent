import type {
  Dimension,
  Equipment,
  Note,
  Opening,
  Soffit,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";

/**
 * Documento del plano: colecciones indexadas por id. Es la fuente de verdad
 * (D16). Todas las longitudes están en mm.
 *
 * Invariante: `equipment[id].provisional === (catalog_id === undefined)`.
 * Las operaciones lo mantienen; un documento externo debe cumplirlo.
 */
export interface Doc {
  walls: Record<string, Wall>;
  openings: Record<string, Opening>;
  soffits: Record<string, Soffit>;
  equipment: Record<string, Equipment>;
  dimensions: Record<string, Dimension>;
  notes: Record<string, Note>;
  underlays: Record<string, Underlay>;
}

export const emptyDoc = (): Doc => ({
  walls: {},
  openings: {},
  soffits: {},
  equipment: {},
  dimensions: {},
  notes: {},
  underlays: {},
});

/** Copia profunda. `apply` trabaja sobre una copia: la entrada nunca cambia. */
export const cloneDoc = (doc: Doc): Doc => structuredClone(doc);

/**
 * Serialización canónica: claves ordenadas, `undefined` omitido. Dos documentos
 * son iguales si y solo si sus serializaciones canónicas son iguales.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item !== undefined) {
        out[key] = canonicalize(item);
      }
    }
    return out;
  }
  return value;
}

export const docsEqual = (a: Doc, b: Doc): boolean => canonicalJson(a) === canonicalJson(b);

export const hasId = <T>(record: Record<string, T>, id: string): boolean =>
  Object.hasOwn(record, id);

/** Ids en orden ascendente (orden de código): determinista. */
export const sortedIds = <T>(record: Record<string, T>): string[] => Object.keys(record).sort();

/**
 * Siguiente id libre con prefijo, por número máximo + 1. Determinista y sin
 * contador oculto en el documento. Ej.: `w1`, `w2` → `w3`.
 */
export function nextId<T>(prefix: string, record: Record<string, T>): string {
  let max = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  for (const id of Object.keys(record)) {
    const match = pattern.exec(id);
    if (match?.[1] !== undefined) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `${prefix}${max + 1}`;
}
