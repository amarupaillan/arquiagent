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
  /**
   * Contador monótono por prefijo de id (`w`, `o`, `s`, `e`, `d`, `n`). Avanza al
   * crear sin `id`, así que un id borrado hacia adelante no se reutiliza. `invert`
   * lo rebobina (vía `seq.set`) al deshacer, para que deshacer y rehacer den el
   * mismo id. Opcional: un documento sin `seq` se trata como `{}`.
   */
  seq?: Record<string, number>;
}

export const emptyDoc = (): Doc => ({
  walls: {},
  openings: {},
  soffits: {},
  equipment: {},
  dimensions: {},
  notes: {},
  underlays: {},
  seq: {},
});

/** Copia profunda. `apply` trabaja sobre una copia: la entrada nunca cambia. */
export const cloneDoc = (doc: Doc): Doc => {
  const copy = structuredClone(doc);
  copy.seq = { ...(doc.seq ?? {}) };
  return copy;
};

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
 * Asigna un id nuevo con prefijo y avanza el contador `doc.seq[prefix]`.
 * USO INTERNO de `apply`: muta `doc`, que es siempre el documento de trabajo.
 * No se exporta desde el índice del paquete. Si hay ids explícitos con ese
 * prefijo por encima del contador, se salta por encima de ellos.
 */
export function takeId<T>(doc: Doc, prefix: string, record: Record<string, T>): string {
  const counters = doc.seq ?? {};
  doc.seq = counters;
  let max = counters[prefix] ?? 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  for (const id of Object.keys(record)) {
    const match = pattern.exec(id);
    if (match?.[1] !== undefined) {
      max = Math.max(max, Number(match[1]));
    }
  }
  const next = max + 1;
  counters[prefix] = next;
  return `${prefix}${next}`;
}
