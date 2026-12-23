import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";

import { dropFinishesOf } from "./finishes.ts";

/** Prefijos cerrados de los ids automáticos. */
export const COUNTER_PREFIXES = [
  "w",
  "o",
  "s",
  "e",
  "d",
  "n",
  "r",
  "c",
  "k",
  "z",
  "l",
  "p",
  "f",
] as const;
export type CounterPrefix = (typeof COUNTER_PREFIXES)[number];

/**
 * Documento del plano (`PlanDoc` v2 de plan-contract): colecciones indexadas por id. Es la fuente
 * de verdad (D16). Todas las longitudes están en mm.
 *
 * Invariante: `equipment[id].provisional === (catalog_id === undefined)`.
 * Las operaciones lo mantienen; un documento externo debe cumplirlo.
 *
 * `seq` (contadores de ids automáticos) es opcional: aparece con la primera asignación automática
 * y se conserva tal cual. `invert` restaura su presencia y su valor exactos.
 */
export type Doc = PlanDoc;

export const emptyDoc = (): Doc => emptyPlan();

/** Colecciones por id que guarda el plano, en el orden del contrato. */
export const ENTITY_COLLECTIONS = [
  "walls",
  "openings",
  "spaces",
  "ceilings",
  "soffits",
  "equipment",
  "elements",
  "dimensions",
  "notes",
  "underlays",
  "services",
  "floor_levels",
] as const;
export type EntityCollection = (typeof ENTITY_COLLECTIONS)[number];

/**
 * Colecciones que solo están en el plano cuando tienen algo. Así un plano sin instalaciones ni
 * desniveles se guarda igual que antes de que existieran.
 */
const OPTIONAL_COLLECTIONS: ReadonlySet<string> = new Set<EntityCollection>([
  "services",
  "floor_levels",
]);

/** ¿Hay una pieza con ese id en esa colección? */
export const holdsId = (doc: Doc, collection: EntityCollection, id: string): boolean =>
  Object.hasOwn(doc[collection] ?? {}, id);

/**
 * Agrega lo que le falta a un plano guardado antes de la versión 2. Solo colecciones vacías, igual
 * que `readPlan`: no inventa nada. Un plano completo se devuelve tal cual, sin copiar.
 */
export function completeDoc(doc: Doc): Doc {
  const empty = emptyPlan();
  const missing = Object.keys(empty).some((key) => !Object.hasOwn(doc, key));
  return missing ? { ...empty, ...doc } : doc;
}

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

/** Todo lo que dice el plano, sin la versión ni el contador de ids. */
export function entitiesOf(doc: Doc): Omit<Doc, "seq" | "version"> {
  const { level, facts, ...rest } = completeDoc(doc);
  return {
    level,
    walls: rest.walls,
    openings: rest.openings,
    spaces: rest.spaces,
    ceilings: rest.ceilings,
    soffits: rest.soffits,
    equipment: rest.equipment,
    elements: rest.elements,
    dimensions: rest.dimensions,
    notes: rest.notes,
    underlays: rest.underlays,
    ...(rest.services ? { services: rest.services } : {}),
    ...(rest.floor_levels ? { floor_levels: rest.floor_levels } : {}),
    facts,
    // Un plano sin terminaciones es igual a uno que nunca las tuvo.
    ...(filled(rest.finishes) ? { finishes: rest.finishes } : {}),
    ...(filled(rest.zones) ? { zones: rest.zones } : {}),
    // Un plano sin luces es igual a uno que nunca las tuvo.
    ...(Object.keys(rest.lights ?? {}).length > 0 ? { lights: rest.lights } : {}),
  };
}

const filled = (record: object | undefined): boolean =>
  record !== undefined && Object.keys(record).length > 0;

/**
 * Equivalencia canónica de entidades: claves ordenadas, sin el contador `seq`.
 * Es la comparación que usan `invert` y sus tests (ver packages/plan-core/README.md).
 */
export const canonicalEntities = (doc: Doc): string => canonicalJson(entitiesOf(doc));

export const hasId = <T>(record: Record<string, T>, id: string): boolean =>
  Object.hasOwn(record, id);

/** Ids en orden ascendente (orden de código): determinista. */
export const sortedIds = (record: object): string[] => Object.keys(record).sort();

/**
 * Asigna un id nuevo con prefijo y avanza su contador. Solo se crea `seq` aquí, al
 * asignar un id automático. USO INTERNO de `apply`: muta `doc` (el documento de
 * trabajo). No se exporta desde el índice del paquete. Si hay ids explícitos con
 * ese prefijo por encima del contador, se salta por encima de ellos.
 */
const DIGITS = /^\d+$/;

export function takeId<T>(doc: Doc, prefix: CounterPrefix, record: Record<string, T>): string {
  const id = nextId(doc, prefix, record);
  doc.seq = { ...doc.seq, [prefix]: Number(id.slice(prefix.length)) };
  return id;
}

/** El id que daría `takeId`, sin gastarlo. */
export function nextId<T>(doc: Doc, prefix: CounterPrefix, record: Record<string, T>): string {
  let max = doc.seq?.[prefix] ?? 0;
  for (const id of Object.keys(record)) {
    if (!id.startsWith(prefix)) continue;
    const digits = id.slice(prefix.length);
    if (DIGITS.test(digits)) {
      max = Math.max(max, Number(digits));
    }
  }
  // El plano puede traer ids escritos por otro ("p1" era una puerta): dos piezas nunca comparten el suyo.
  while (isTaken(doc, `${prefix}${max + 1}`)) max += 1;
  return `${prefix}${max + 1}`;
}

const isTaken = (doc: Doc, id: string): boolean =>
  ENTITY_COLLECTIONS.some((name) => holdsId(doc, name, id)) ||
  Object.hasOwn(doc.zones ?? {}, id) ||
  Object.hasOwn(doc.lights ?? {}, id);

/**
 * Un id borrado no se reutiliza, tampoco si venía escrito en el documento y no del contador: si es
 * el más alto de su prefijo, el contador avanza hasta él.
 */
export function retireId(doc: Doc, prefix: CounterPrefix, id: string): void {
  if (!id.startsWith(prefix)) return;
  const digits = id.slice(prefix.length);
  if (!DIGITS.test(digits) || Number(digits) <= (doc.seq?.[prefix] ?? 0)) return;
  doc.seq = { ...doc.seq, [prefix]: Number(digits) };
}

const PREFIX_OF: Partial<Record<EntityCollection, CounterPrefix>> = {
  walls: "w",
  openings: "o",
  spaces: "r",
  ceilings: "c",
  soffits: "s",
  equipment: "e",
  elements: "k",
  dimensions: "d",
  notes: "n",
  services: "p",
  floor_levels: "f",
};

/** Borra una entidad con sus datos (`facts`) y sus terminaciones, y retira su id. */
export function removeEntity(doc: Doc, collection: EntityCollection, id: string): void {
  const items = doc[collection] ?? {};
  delete items[id];
  if (OPTIONAL_COLLECTIONS.has(collection) && Object.keys(items).length === 0) {
    delete (doc as Partial<Doc>)[collection];
  }
  dropFinishesOf(doc, id);
  for (const key of Object.keys(doc.facts)) {
    if (key.startsWith(`${id}.`)) delete doc.facts[key];
  }
  const prefix = PREFIX_OF[collection];
  if (prefix !== undefined) retireId(doc, prefix, id);
}
