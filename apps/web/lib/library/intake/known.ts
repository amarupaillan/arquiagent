import { pendingOf } from "../sheets.ts";
import type { Product } from "../types.ts";
import { type Known, SHEET } from "./sort.ts";

/** Los equipos a los que se les pueden sumar archivos. */
export function knownOf(products: readonly Product[]): Known[] {
  return [
    ...products.flatMap(({ id, brand, model, name, generic }) =>
      generic || brand === null ? [] : [{ key: id, brand, model, name }],
    ),
    ...pendingOf(products).fresh.map(({ source_key, brand, model, name }) => ({
      key: `${SHEET}${source_key}`,
      brand,
      model,
      name,
    })),
  ];
}
