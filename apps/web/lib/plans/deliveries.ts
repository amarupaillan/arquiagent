import "server-only";

import type { Doc } from "@arquiagent/plan-core";

import { hasPlan } from "../sketch/prompt";
import { byLastChange } from "./home";
import type { ListedPlan } from "./list";
import { type RevisionLink, startsBlank } from "./state";
import { type Db, PlanError } from "./store";

export interface DeliveryVersion {
  id: string;
  seq: number;
  at: string;
}

/** Los archivos de un plano: su última versión guardada y las anteriores. */
export interface Delivery {
  plan: ListedPlan;
  doc: Doc;
  latest: DeliveryVersion;
  earlier: DeliveryVersion[];
}

/** Una versión con su fecha: aquí siempre se pide. */
export type SavedVersion = RevisionLink & { created_at: string };

export interface DeliveriesView {
  ready: Delivery[];
  /** Planos sin nada que bajar: en blanco, con la primera propuesta sin aceptar o que no se entienden. */
  waiting: ListedPlan[];
}

/** Cuántas versiones anteriores se ofrecen. Las demás siguen guardadas. */
const EARLIER_MAX = 12;

/** De cada plano, sus versiones guardadas. Sin los dibujos: aquí solo hacen falta el número y la fecha. */
export async function savedVersions(db: Db): Promise<Map<string, SavedVersion[]>> {
  const { data, error } = await db
    .from("project")
    .select("id, revision(id, seq, parent_id, based_on, created_at)")
    .is("trashed_at", null)
    .eq("revision.kind", "plan")
    .order("seq", { referencedTable: "revision", ascending: false })
    .overrideTypes<Array<{ id: string; revision: SavedVersion[] }>, { merge: false }>();
  if (error) throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar las entregas.");
  return new Map(data.map((row) => [row.id, row.revision]));
}

export function deliveriesOf(
  plans: readonly ListedPlan[],
  versions: ReadonlyMap<string, SavedVersion[]>,
): DeliveriesView {
  const view: DeliveriesView = { ready: [], waiting: [] };
  for (const plan of byLastChange(plans)) {
    const { saved } = plan;
    if (!saved?.doc || !hasPlan(saved.doc)) {
      view.waiting.push(plan);
      continue;
    }
    const all = versions.get(plan.id) ?? [];
    view.ready.push({
      plan,
      doc: saved.doc,
      latest: { id: saved.id, seq: plan.version, at: saved.at },
      earlier: all
        .filter((row) => row.seq < plan.version && !startsBlank(all, row.id))
        .slice(0, EARLIER_MAX)
        .map((row) => ({ id: row.id, seq: row.seq, at: row.created_at })),
    });
  }
  return view;
}
