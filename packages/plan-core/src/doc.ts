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
/** Prefijos cerrados de los ids automáticos. */
export const COUNTER_PREFIXES = ["w", "o", "s", "e", "d", "n"] as const;
export type CounterPrefix = (typeof COUNTER_PREFIXES)[number];
export type Counters = Partial<Record<CounterPrefix, number>>;

export interface Doc {
  walls: Record<string, Wall>;
  openings: Record<string, Opening>;
  soffits: Record<string, Soffit>;
  equipment: Record<string, Equipment>;
  dimensions: Record<string, Dimension>;
  notes: Record<string, Note>;
  underlays: Record<string, Underlay>;
  /**
   * Contadores de ids automáticos. Política: es opcional. Aparece con la primera
   * asignación automática y se conserva tal cual. `invert` restaura su presencia
   * y su valor exactos (un documento sin `seq` vuelve sin `seq`).
   */
  seq?: Counters;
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

/** Copia profunda. `apply` trabaja sobre una copia: la entrada nunca cambia. Conserva la forma (con o sin `seq`). */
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

/**
 * ¿Son el mismo plano? Compara las entidades (`canonicalEntities`), no el contador
 * `seq`: dos documentos con las mismas entidades son el mismo plano.
 */
export const docsEqual = (a: Doc, b: Doc): boolean => canonicalEntities(a) === canonicalEntities(b);

/** Las siete colecciones de entidades, sin el contador de ids. */
export function entitiesOf(doc: Doc): Omit<Doc, "seq"> {
  return {
    walls: doc.walls,
    openings: doc.openings,
    soffits: doc.soffits,
    equipment: doc.equipment,
    dimensions: doc.dimensions,
    notes: doc.notes,
    underlays: doc.underlays,
  };
}

/**
 * Equivalencia canónica de entidades: claves ordenadas, sin el contador `seq`.
 * Es la comparación que usan `invert` y sus tests (ver packages/plan-core/README.md).
 */
export const canonicalEntities = (doc: Doc): string => canonicalJson(entitiesOf(doc));

export const hasId = <T>(record: Record<string, T>, id: string): boolean =>
  Object.hasOwn(record, id);

/** Ids en orden ascendente (orden de código): determinista. */
export const sortedIds = <T>(record: Record<string, T>): string[] => Object.keys(record).sort();

/**
 * Asigna un id nuevo con prefijo y avanza su contador. Solo se crea `seq` aquí, al
 * asignar un id automático. USO INTERNO de `apply`: muta `doc` (el documento de
 * trabajo). No se exporta desde el índice del paquete. Si hay ids explícitos con
 * ese prefijo por encima del contador, se salta por encima de ellos.
 */
const DIGITS = /^\d+$/;

export function takeId<T>(doc: Doc, prefix: CounterPrefix, record: Record<string, T>): string {
  doc.seq ??= {};
  const counters = doc.seq;
  let max = counters[prefix] ?? 0;
  for (const id of Object.keys(record)) {
    if (!id.startsWith(prefix)) continue;
    const digits = id.slice(prefix.length);
    if (DIGITS.test(digits)) {
      max = Math.max(max, Number(digits));
    }
  }
  const next = max + 1;
  counters[prefix] = next;
  return `${prefix}${next}`;
}
