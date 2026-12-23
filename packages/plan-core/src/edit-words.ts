import {
  type Component,
  groupOf,
  type PartChange,
  type PartSpec,
} from "@arquiagent/ops-schema";

import type { EquipmentKind } from "./kinds.ts";
import { capital } from "./names.ts";
import { byPart, countWords, materialWords, partName, specWords } from "./part-names.ts";

/**
 * Qué cambia una orden, una línea por cosa. Sale de los datos: nunca de lo que la IA dice que hizo.
 * `after` es la pieza ya cambiada.
 */
export function editWords(
  changes: readonly PartChange[],
  material: string | null | undefined,
  after: Component | null | undefined,
  kind: EquipmentKind | undefined,
): string[] {
  const lines: string[] = [];
  if (material) lines.push(`Toda de ${materialWords(material)}`);
  if (material === null) lines.push("Con su material de siempre");
  for (const change of [...changes].sort((a, b) => byPart(a.part, b.part))) {
    const { part } = change;
    const spec = after?.parts[part] ?? {};
    const count = after?.parts[groupOf(part)]?.count;
    const name = partName(part, {
      spec,
      ...(kind ? { kind } : {}),
      ...(count === undefined ? {} : { count }),
    });
    if (typeof change.count === "number") {
      lines.push(`Quedó con ${countWords(part, change.count, kind)}`);
    }
    const entries = Object.entries(change).filter(([field]) => field !== "part");
    const asked = Object.fromEntries(
      entries.filter(
        ([field, value]) =>
          !["count", "name", "reset"].includes(field) && value !== undefined && value !== null,
      ),
    ) as PartSpec;
    const words = specWords(asked);
    if (change.hidden === false && !change.shape) words.unshift("puesta");
    const back = change.reset === true || entries.some(([, value]) => value === null);
    if (words.length > 0) lines.push(`${capital(name)}: ${words.join(", ")}`);
    else if (back) lines.push(`${capital(name)}: como venía`);
  }
  return lines;
}
