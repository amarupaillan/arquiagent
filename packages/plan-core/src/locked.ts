import { isLocked } from "@arquiagent/ops-schema";

import { canonicalJson, type Doc } from "./doc.ts";

/**
 * Un producto de marca es como su ficha dice. Por donde venga el cambio (la IA que lee croquis, una
 * orden directa), si sigue siendo ese producto no puede quedar con otra forma. null: ninguno cambió.
 */
export function alteredProduct(before: Doc, after: Doc): string | null {
  for (const [id, piece] of Object.entries(after.equipment)) {
    const was = Object.hasOwn(before.equipment, id) ? before.equipment[id] : undefined;
    if (!was || !isLocked(piece) || was.catalog_id !== piece.catalog_id) continue;
    const form = ({ footprint, height, build, component }: typeof piece): string =>
      canonicalJson({
        footprint,
        height: height ?? null,
        build: build ?? null,
        component: component ?? null,
      });
    if (form(was) !== form(piece)) {
      return `«${piece.label}» es un producto de marca y no se modifica. Cámbielo por otro modelo o por una copia propia.`;
    }
  }
  return null;
}
