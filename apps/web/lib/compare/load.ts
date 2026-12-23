import "server-only";

import type { Doc } from "@arquiagent/plan-core";

import { readDoc } from "../plans/doc";
import { PlanError } from "../plans/errors";
import type { PlanVersion } from "../plans/state";
import { type Db, loadPlan, unavailable } from "../plans/store";

export interface ComparedVersion {
  version: PlanVersion;
  doc: Doc;
}

export interface LoadedComparison {
  plan: { id: string; name: string };
  versions: PlanVersion[];
  /** null: el plano tiene una sola versión guardada. */
  pair: { before: ComparedVersion; after: ComparedVersion } | null;
}

/**
 * Dos versiones guardadas de un plano. Sin elegir, la vigente contra la anterior que sigue en pie. null:
 * el plano no existe o no es de esta organización. Lanza `PlanError` si está en la papelera, si una de
 * las versiones no es de este plano o si no se puede leer.
 */
export async function loadComparison(
  db: Db,
  orgId: string,
  planId: string,
  asked: { before?: string | undefined; after?: string | undefined } = {},
): Promise<LoadedComparison | null> {
  const plan = await loadPlan(db, planId, orgId);
  if (!plan) return null;
  const { versions } = plan;
  const loaded = { plan: { id: plan.id, name: plan.name }, versions };
  const find = (id: string): PlanVersion => {
    const version = versions.find((item) => item.id === id);
    if (!version) throw new PlanError(404, "NOT_FOUND", "Esa versión no es de este plano.");
    return version;
  };
  const after = asked.after === undefined ? versions[0] : find(asked.after);
  const before = asked.before === undefined ? previousTo(versions, after) : find(asked.before);
  if (!before || !after) return { ...loaded, pair: null };

  const { data, error } = await db
    .from("revision")
    .select("id, doc")
    .eq("project_id", planId)
    .eq("kind", "plan")
    .in("id", [before.id, after.id]);
  if (error) throw unavailable();
  const read = (version: PlanVersion): ComparedVersion => {
    const row = data.find((item) => item.id === version.id);
    if (!row) throw unavailable();
    return { version, doc: readDoc(row.doc) };
  };
  return { ...loaded, pair: { before: read(before), after: read(after) } };
}

/** La anterior que no se deshizo; si no queda ninguna, cualquiera anterior. */
function previousTo(
  versions: readonly PlanVersion[],
  after: PlanVersion | undefined,
): PlanVersion | undefined {
  const older = versions.filter((item) => after !== undefined && item.seq < after.seq);
  return older.find((item) => item.standing) ?? older[0] ?? versions.find((v) => v !== after);
}
