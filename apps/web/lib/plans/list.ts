import "server-only";

import type { Doc } from "@arquiagent/plan-core";

import { docOrEmpty } from "./doc";
import { type IntentRow, pendingProposal, type ProposalRow, withProposal } from "./state";
import { type Db, PlanError, SKETCH_SOURCE } from "./store";

export interface PlanCard {
  id: string;
  name: string;
  createdAt: string;
  version: number;
  doc: Doc;
  pending: boolean;
}

const MAX_PLANS = 60;

interface EmbeddedRow {
  id: string;
  name: string;
  created_at: string;
  revision: Array<{ id: string; seq: number; doc: unknown }>;
  intent: IntentRow[];
  proposal: ProposalRow[];
}

/** Planos de la organización, del más nuevo al más antiguo, con lo último de cada uno. */
export async function listPlans(db: Db): Promise<PlanCard[]> {
  const { data, error } = await db
    .from("project")
    .select(
      `id, name, created_at,
       revision(id, seq, doc),
       intent(id, revision_id, transcript, snapshot_path, created_by, created_at),
       proposal(id, intent_id, revision_id, status, ops, reading, details, created_at)`,
    )
    .eq("revision.kind", "plan")
    .eq("proposal.source", SKETCH_SOURCE)
    .order("created_at", { ascending: false })
    .order("seq", { referencedTable: "revision", ascending: false })
    .order("created_at", { referencedTable: "intent", ascending: false })
    .order("created_at", { referencedTable: "proposal", ascending: false })
    .limit(MAX_PLANS)
    .limit(1, { referencedTable: "revision" })
    .limit(1, { referencedTable: "intent" })
    .limit(1, { referencedTable: "proposal" })
    .overrideTypes<EmbeddedRow[], { merge: false }>();
  if (error) {
    throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar los planos.");
  }
  return data.map((row) => {
    const current = row.revision[0];
    const base = docOrEmpty(current?.doc);
    const pending = pendingProposal(current?.id ?? null, row.intent, row.proposal);
    const proposed = pending ? withProposal(base, pending) : null;
    return {
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      version: current?.seq ?? 1,
      doc: proposed ?? base,
      pending: proposed !== null,
    };
  });
}
