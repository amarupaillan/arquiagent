import { z } from "zod";

import list from "./goal-list.json" with { type: "json" };
import { plain } from "./kinds.ts";
import { needsWritten } from "./portal/written.ts";
import { siteOf } from "./sites.ts";
import { knownSupplier } from "./suppliers.ts";
import type { Product } from "./types.ts";

/**
 * Los equipos más usados, que son la meta de la librería. `goal-list.json` es la fuente: la tabla de
 * `docs/catalogo/lista-equipos.md` se escribe desde ahí con `scripts/equipment-goal.ts`.
 */
export const GROUPS = {
  coccion: "Cocción",
  frio: "Frío",
  lavado: "Lavado",
  preparacion: "Preparación",
  acero: "Acero inoxidable",
  extraccion: "Extracción",
  autoservicio: "Autoservicio y línea",
  bar: "Bar y café",
} as const;
export type Group = keyof typeof GROUPS;

const Item = z.strictObject({
  group: z.enum(Object.keys(GROUPS) as [Group, ...Group[]]),
  type: z.string().min(3),
  brand: z.string().min(1),
  model: z.string().min(1),
  why: z.string().min(10),
  /** La página que dice que es de los más usados. null: es criterio nuestro. */
  whySource: z.url().nullable(),
  /** La página que se abrió y nombra el modelo. null: por confirmar. */
  source: z.url().nullable(),
  /** Si se ve un 3D para bajar en la página de la marca. */
  model3d: z.enum(["yes", "account", "unseen"]),
  note: z.string(),
});
export type GoalItem = z.infer<typeof Item>;
export const GOAL: readonly GoalItem[] = z.array(Item).parse(list);

/** Qué falta para tener un equipo completo, en el orden en que conviene resolverlo. */
export type Lack =
  "permission" | "account" | "sheet" | "model" | "format" | "unpublished" | "unconfirmed";

export interface GoalRow extends GoalItem {
  /** El producto de la librería, si ya está. */
  product: string | null;
  /** Se saben sus medidas o sus conexiones. Sin eso está en la librería, pero sin ficha. */
  hasSheet: boolean;
  hasModel: boolean;
  /** null: tiene su ficha y su 3D. */
  lack: Lack | null;
}

/** Los nombres por los que se conoce un modelo, sin espacios ni signos. */
export function codesOf(model: string): Set<string> {
  // "SkyLine ChillS 101 (727738)": cualquiera de los dos sirve, si el segundo es un código.
  const inside = [...model.matchAll(/\(([^)]*)\)/g)].map(([, code = ""]) => code);
  const codes = inside.filter((code) => /^[A-Z\d-]+$/.test(code) && /\d{3}/.test(code));
  return new Set([model.replace(/\([^)]*\)/g, " "), ...codes].map((name) => joined(plain(name))));
}
const joined = (text: string): string => text.replaceAll(" ", "");

/** Si el texto nombra el modelo con palabras completas: "T 49 HC" es "T-49-HC", y "T-49F-HC" no. */
function names(text: string, codes: ReadonlySet<string>): boolean {
  const words = plain(text).split(" ");
  return words.some((_, from) => {
    let said = "";
    return words.slice(from).some((word) => codes.has((said += word)));
  });
}
function isSame(item: GoalItem, product: Product): boolean {
  if (product.generic) return false;
  const own = product.brand === null ? plain(product.name) : plain(product.brand);
  if (!` ${own} `.includes(` ${plain(item.brand)} `) && !plain(item.brand).startsWith(`${own} `)) {
    return false;
  }
  const codes = codesOf(item.model);
  return names(product.model ?? "", codes) || names(product.name, codes);
}

function lackOf(item: GoalItem, product: Product | undefined, permitted: Permitted): Lack | null {
  if (product?.model3d) return product.model3d.ready ? null : "format";
  if (!product && item.source === null) return "unconfirmed";
  // La página de la fuente puede ser de una tienda: quien exige el permiso es la marca.
  const site = knownSupplier(item.brand)?.site ?? (item.source ? siteOf(new URL(item.source)) : "");
  if (needsWritten(site) && !permitted(site)) return "permission";
  if (!product || !hasSheet(product)) return "sheet";
  if (item.model3d === "account") return "account";
  return item.model3d === "yes" ? "model" : "unpublished";
}
const hasSheet = ({ dims, facts = [] }: Product): boolean =>
  dims !== null || facts.some(({ type }) => !["none", "note", "photo"].includes(type));

/** Si hay permiso escrito para traer archivos de un sitio que lo exige. */
export type Permitted = (site: string) => boolean;

export interface Goal {
  rows: GoalRow[];
  total: number;
  sheets: number;
  models: number;
  /** Cuántos faltan por cada motivo, del más común al menos. */
  lacks: Array<{ lack: Lack; count: number }>;
}

/** Cuántos de los equipos de la meta ya están en la librería, y por qué faltan los demás. */
export function goalOf(
  products: readonly Product[],
  permitted: Permitted = () => false,
  items: readonly GoalItem[] = GOAL,
): Goal {
  const rows = items.map((item): GoalRow => {
    const same = products.filter((product) => isSame(item, product));
    // Si está dos veces, cuenta el que trae más.
    const product =
      same.find(({ model3d }) => model3d?.ready) ?? same.find(({ model3d }) => model3d) ?? same[0];
    return {
      ...item,
      product: product?.id ?? null,
      hasSheet: product !== undefined && hasSheet(product),
      hasModel: Boolean(product?.model3d),
      lack: lackOf(item, product, permitted),
    };
  });
  const counts = new Map<Lack, number>();
  for (const { lack } of rows) if (lack) counts.set(lack, (counts.get(lack) ?? 0) + 1);
  return {
    rows,
    total: rows.length,
    sheets: rows.filter((row) => row.hasSheet).length,
    models: rows.filter(({ hasModel }) => hasModel).length,
    lacks: [...counts].map(([lack, count]) => ({ lack, count })).sort((a, b) => b.count - a.count),
  };
}
