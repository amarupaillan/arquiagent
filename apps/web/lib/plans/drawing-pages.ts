import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  elevationPages,
  fabricationPages,
  type Page,
  type SectionLine,
  sectionPage,
} from "@arquiagent/scene-core/drawings";
import { z } from "zod";

export const KINDS = ["elevaciones", "corte", "fabricacion"] as const;
export type DrawingKind = (typeof KINDS)[number];

/** Dos puntos del plano en mm: `x1,y1,x2,y2`. */
const Line = z
  .string()
  .max(80)
  .regex(/^-?\d{1,7}(?:,-?\d{1,7}){3}$/)
  .transform((text): SectionLine => {
    const [ax, ay, bx, by] = text.split(",").map(Number) as [number, number, number, number];
    return { a: { x: ax, y: ay }, b: { x: bx, y: by } };
  });

export const DrawingQuery = z.object({
  tipo: z.enum(KINDS),
  /** Una sola lámina. Sin él, todas las de ese tipo. */
  cual: z.string().min(1).max(200).optional(),
  linea: Line.optional(),
  /** Mirar hacia el otro lado de la línea. */
  lado: z.literal("otro").optional(),
});
export type DrawingQuery = z.infer<typeof DrawingQuery>;

/** Las láminas pedidas. Vacío: no hay ninguna. La pantalla y los archivos salen de aquí mismo. */
export function pagesFor(plan: PlanDoc, query: DrawingQuery): Page[] {
  if (query.tipo === "elevaciones") return elevationPages(plan, query.cual);
  if (query.tipo === "fabricacion") return fabricationPages(plan, query.cual);
  if (query.linea === undefined) return [];
  const page = sectionPage(plan, { ...query.linea, flip: query.lado === "otro" });
  return page ? [page] : [];
}

/** La dirección de un archivo, con lo mismo que se está viendo. */
export function drawingHref(
  planId: string,
  version: string,
  formato: "pdf" | "dxf",
  query: { tipo: DrawingKind; cual?: string; line?: SectionLine },
): string {
  const { tipo, cual, line } = query;
  const params = new URLSearchParams({ version, formato, tipo });
  if (cual !== undefined) params.set("cual", cual);
  if (line) {
    params.set("linea", [line.a.x, line.a.y, line.b.x, line.b.y].map(Math.round).join(","));
    if (line.flip) params.set("lado", "otro");
  }
  return `/api/planos/${planId}/laminas?${params}`;
}
