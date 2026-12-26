import "server-only";

import { z } from "zod";

import type { Member } from "../auth/session";
import { publicUrl } from "../library/sites";
import { DimsInput } from "../library/store";
import { docOrEmpty } from "../plans/doc";
import { PlanError } from "../plans/errors";
import { type Db, unavailable } from "../plans/store";
import { openPlan } from "../quote/store";
import { type Fact, type ServiceCatalog, servicesOf, type ServiceTable } from "./table";

export interface ServicesView {
  planId: string;
  name: string;
  version: { id: string; seq: number; isLast: boolean };
  table: ServiceTable;
}

/** El cuadro de una versión guardada, la última si no se dice cuál. No se guarda: sale del plano. */
export async function loadServices(
  db: Db,
  member: Member,
  planId: string,
  wanted?: string,
): Promise<ServicesView> {
  const name = await openPlan(db, member, planId);
  const revisions = await db
    .from("revision")
    .select("id, seq")
    .eq("project_id", planId)
    .eq("kind", "plan")
    .order("seq", { ascending: false });
  if (revisions.error) throw unavailable();
  const last = revisions.data[0];
  const version = wanted ? revisions.data.find(({ id }) => id === wanted) : last;
  if (!version) {
    throw wanted
      ? new PlanError(404, "NOT_FOUND", "Esa versión no existe.")
      : new PlanError(409, "EMPTY", "Todavía no hay un plano.");
  }
  const { data, error } = await db
    .from("revision")
    .select("doc")
    .eq("project_id", planId)
    .eq("id", version.id)
    .maybeSingle();
  if (error || !data) throw unavailable();
  const doc = docOrEmpty(data.doc);
  const ids = Object.values(doc.equipment).map((piece) => piece.catalog_id);
  return {
    planId,
    name,
    version: { id: version.id, seq: version.seq, isLast: version.id === last?.id },
    table: servicesOf(doc, await catalogOf(db, member, ids)),
  };
}

const RawFact = z.object({
  type: z.string(),
  spec: z.string().trim().min(1),
  source: z.string().trim().min(1).nullable().catch(null).default(null),
});

/** Los datos de una ficha. Uno que no se entiende se salta: los demás siguen sirviendo. */
export const readFacts = (raw: unknown): Fact[] =>
  (Array.isArray(raw) ? raw : []).flatMap((item) => RawFact.safeParse(item).data ?? []);

/** Ids por consulta: van en la dirección, que tiene un largo máximo. */
const CHUNK = 100;

async function catalogOf(
  db: Db,
  member: Member,
  wanted: ReadonlyArray<string | undefined>,
): Promise<ServiceCatalog> {
  // Un id que no es uuid haría fallar la consulta completa.
  const ids = [...new Set(wanted)].filter((id): id is string => z.uuid().safeParse(id).success);
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK),
  );
  const answers = await Promise.all(
    chunks.map((chunk) =>
      db
        .from("catalog_item")
        .select("id, name, brand, model, category, dims_mm, source_url, status, requirements")
        .eq("org_id", member.orgId)
        .in("id", chunk),
    ),
  );
  return new Map(
    answers.flatMap(({ data, error }) => {
      if (error) throw unavailable();
      return data.map(
        (row) =>
          [
            row.id,
            {
              name: row.name ?? ([row.brand, row.model].filter(Boolean).join(" ") || row.category),
              brand: row.brand,
              model: row.model,
              dims: DimsInput.safeParse(row.dims_mm).data ?? null,
              url: publicUrl(row.source_url ?? "")?.href ?? null,
              confirmed: row.status === "confirmed",
              facts: readFacts(row.requirements),
            },
          ] as const,
      );
    }),
  );
}
