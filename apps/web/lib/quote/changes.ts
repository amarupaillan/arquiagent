import { type Catalog, type Item, type SavedLines, unitPrice } from "./lines";

export interface QuoteChange {
  id: string;
  kind: "added" | "removed" | "changed" | "moved";
  name: string;
  detail: string;
  /** Cuánto cambia el neto. null: falta un precio para saberlo. */
  delta: number | null;
}

const ORDER = { added: 0, removed: 1, changed: 2, moved: 3 } as const;

/**
 * Qué cambió en la lista entre dos versiones. Las dos se valorizan con los precios de hoy: la
 * diferencia es solo por el cambio de diseño.
 */
export function quoteChanges(
  before: readonly Item[],
  after: readonly Item[],
  catalog: Catalog,
  saved: SavedLines,
): QuoteChange[] {
  const old = new Set(quoted(before));
  const now = new Set(quoted(after));
  const pairs: Array<[Item | null, Item | null]> = [];
  // Primero lo que sigue igual. Una lectura nueva reparte los ids de otra forma, así que la misma
  // pieza con otro id va antes que otra pieza con el mismo id.
  const rules: Array<(from: Item, to: Item) => boolean> = [
    (from, to) => from.id === to.id && from.key === to.key,
    (from, to) => from.key === to.key,
    (from, to) => from.id === to.id,
  ];
  for (const same of rules) {
    for (const item of now) {
      const twin = [...old].find((candidate) => same(candidate, item));
      if (!twin) continue;
      pairs.push([twin, item]);
      old.delete(twin);
      now.delete(item);
    }
  }
  for (const item of now) pairs.push([null, item]);
  for (const item of old) pairs.push([item, null]);

  const nameOf = (item: Item): string => catalog.get(item.catalogId ?? "")?.name ?? item.name;
  const price = (item: Item | null): number | null =>
    item === null ? 0 : unitPrice(item, catalog, saved);
  const states = new Map(after.map((item) => [item.id, item.stays]));
  return pairs
    .flatMap(([from, to]): QuoteChange[] => {
      const item = to ?? from;
      if (item === null) return [];
      const [was, is] = [price(from), price(to)];
      const base = {
        id: item.id,
        name: nameOf(item),
        delta: was === null || is === null ? null : is - was,
      };
      if (from === null) return [{ ...base, kind: "added", detail: item.detail }];
      if (to === null) {
        const stays = states.get(from.id);
        const why = stays ? (stays === "existing" ? "queda como existente" : "se retira") : null;
        return [{ ...base, kind: "removed", detail: why ?? from.detail }];
      }
      if (from.key !== to.key) {
        const renamed = nameOf(from) !== nameOf(to);
        const detail = renamed
          ? `${nameOf(from)} (${from.detail}) pasó a ${nameOf(to)} (${to.detail})`
          : `${from.detail} pasó a ${to.detail}`;
        return [{ ...base, kind: "changed", detail }];
      }
      if (from.place !== to.place) {
        return [{ ...base, kind: "moved", detail: "El precio no cambia", delta: 0 }];
      }
      return [];
    })
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name, "es"));
}

const quoted = (items: readonly Item[]): Item[] => items.filter((item) => item.stays === null);
