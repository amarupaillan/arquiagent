import {
  Dimension,
  Equipment,
  Note,
  Op,
  Opening,
  Soffit,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";
import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { z } from "zod";

const DocSchema = z.object({
  walls: z.record(z.string(), Wall),
  openings: z.record(z.string(), Opening),
  soffits: z.record(z.string(), Soffit),
  equipment: z.record(z.string(), Equipment),
  dimensions: z.record(z.string(), Dimension),
  notes: z.record(z.string(), Note),
  underlays: z.record(z.string(), Underlay),
  seq: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

/** Documento guardado en `revision.doc`. Uno que no cumple la forma se trata como plano vacío. */
export function readDoc(raw: unknown): Doc {
  const parsed = DocSchema.safeParse(raw);
  return parsed.success ? (parsed.data as Doc) : emptyDoc();
}

export const docOrEmpty = (raw: unknown): Doc => (raw === undefined ? emptyDoc() : readDoc(raw));

/** Operaciones guardadas en `proposal.ops`. null: no se pueden usar. */
export function readOps(raw: unknown): Op[] | null {
  const parsed = z.array(Op).safeParse(raw);
  return parsed.success ? parsed.data : null;
}
