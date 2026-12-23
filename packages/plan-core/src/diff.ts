import { completeDoc, type Doc, ENTITY_COLLECTIONS } from "./doc.ts";

export type Collection = (typeof ENTITY_COLLECTIONS)[number];

export interface EntityRef {
  collection: Collection;
  id: string;
}

export interface EntityChange extends EntityRef {
  /** Campos que cambiaron, en orden alfabético. */
  fields: string[];
}

export interface DocDiff {
  added: EntityRef[];
  removed: EntityRef[];
  changed: EntityChange[];
  /** Campos del nivel que cambiaron (hoy, `ceiling_h`). */
  level: string[];
  /** Claves cuya procedencia se agregó, se quitó o cambió. */
  facts: string[];
  /** Destinos cuya terminación cambió, y zonas del piso. */
  finishes: string[];
  /** Ids de las luces que se pusieron, se sacaron o cambiaron. */
  lights: string[];
}

/**
 * Qué cambió entre dos documentos, pieza por pieza. Compara el contenido, no el orden de las
 * claves, y no mira `seq`: gastar un número de id no cambia el plano.
 */
export function diffDocs(before: Doc, after: Doc): DocDiff {
  const [from, to] = [completeDoc(before), completeDoc(after)];
  const diff: DocDiff = {
    added: [],
    removed: [],
    changed: [],
    level: changedKeys(from.level, to.level),
    facts: changedKeys(from.facts, to.facts),
    finishes: [
      ...changedKeys(from.finishes ?? {}, to.finishes ?? {}),
      ...changedKeys(from.zones ?? {}, to.zones ?? {}),
    ],
    lights: changedKeys(from.lights ?? {}, to.lights ?? {}),
  };
  for (const collection of ENTITY_COLLECTIONS) {
    const [old, now] = [from[collection] ?? {}, to[collection] ?? {}] as [Entities, Entities];
    for (const id of changedKeys(old, now)) {
      if (!Object.hasOwn(old, id)) diff.added.push({ collection, id });
      else if (!Object.hasOwn(now, id)) diff.removed.push({ collection, id });
      else {
        const fields = changedKeys(old[id] as object, now[id] as object);
        diff.changed.push({ collection, id, fields });
      }
    }
  }
  return diff;
}

type Entities = Record<string, object>;

function changedKeys(before: object, after: object): string[] {
  const [old, now] = [before, after] as [Record<string, unknown>, Record<string, unknown>];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])]
    .filter((key) => stable(old[key]) !== stable(now[key]))
    .sort();
}

/** JSON con las claves ordenadas: dos objetos iguales dan el mismo texto. */
const stable = (value: unknown): string | undefined =>
  JSON.stringify(value, (_, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
