import "server-only";

import { type Doc, docsEqual, emptyDoc } from "@arquiagent/plan-core";

import { hasPlan } from "../sketch/prompt";
import { readDoc } from "./doc";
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

export interface SavedVersions {
  /** Versiones de cada plano, de la más nueva a la más antigua. */
  byPlan: ReadonlyMap<string, SavedVersion[]>;
  /** Planos cuya primera versión es la hoja en blanco. Uno que llegó de Levanta parte ya dibujado. */
  startedBlank: ReadonlySet<string>;
}

/** De cada plano, sus versiones guardadas. Solo se lee el dibujo de la primera, para saber si está en blanco. */
export async function savedVersions(db: Db, planIds: readonly string[]): Promise<SavedVersions> {
  if (planIds.length === 0) return { byPlan: new Map(), startedBlank: new Set() };
  const [all, first] = await Promise.all([
    db
      .from("project")
      .select("id, revision(id, seq, parent_id, based_on, created_at)")
      .in("id", planIds)
      .eq("revision.kind", "plan")
      .order("seq", { referencedTable: "revision", ascending: false })
      .overrideTypes<Array<{ id: string; revision: SavedVersion[] }>, { merge: false }>(),
    db
      .from("revision")
      .select("project_id, doc")
      .in("project_id", planIds)
      .eq("kind", "plan")
      .eq("seq", 1),
  ]);
  if (all.error || first.error) {
    throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar las entregas.");
  }
  return {
    byPlan: new Map(all.data.map((row) => [row.id, row.revision])),
    startedBlank: new Set(
      first.data.filter((row) => isBlank(row.doc)).map((row) => row.project_id),
    ),
  };
}

/** Uno que no se entiende no está en blanco: al bajarlo, la app explica qué le pasa. */
function isBlank(raw: unknown): boolean {
  try {
    return docsEqual(readDoc(raw), emptyDoc());
  } catch {
    return false;
  }
}

export function deliveriesOf(
  plans: readonly ListedPlan[],
  { byPlan, startedBlank }: SavedVersions,
): DeliveriesView {
  const view: DeliveriesView = { ready: [], waiting: [] };
  for (const plan of byLastChange(plans)) {
    const { saved } = plan;
    if (!saved?.doc || !hasPlan(saved.doc)) {
      view.waiting.push(plan);
      continue;
    }
    const all = byPlan.get(plan.id) ?? [];
    const blank = (id: string) => startedBlank.has(plan.id) && startsBlank(all, id);
    view.ready.push({
      plan,
      doc: saved.doc,
      latest: { id: saved.id, seq: plan.version, at: saved.at },
      earlier: all
        .filter((row) => row.seq < plan.version && !blank(row.id))
        .map((row) => ({ id: row.id, seq: row.seq, at: row.created_at })),
    });
  }
  return view;
}
