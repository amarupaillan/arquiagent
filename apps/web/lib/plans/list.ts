import "server-only";

import type { Doc } from "@arquiagent/plan-core";

import { docOrEmpty, isUnreadable } from "./doc";
import { type IntentRow, pendingProposal, type ProposalRow, withProposal } from "./state";
import { type Db, PlanError, SKETCH_SOURCE } from "./store";

/** Un plano que no se entiende no puede botar la lista de los demás. */
function docOrNull(raw: unknown): Doc | null {
  try {
    return docOrEmpty(raw);
  } catch (error) {
    if (isUnreadable(error)) return null;
    throw error;
  }
}

export interface PlanCard {
  id: string;
  name: string;
  createdAt: string;
  /** Lo último que pasó: el plano se creó, alguien escribió o llegó una propuesta. */
  updatedAt: string;
  /** Lo último que escribió el arquitecto, para reconocer el plano en la lista. */
  lastSaid: string | null;
  version: number;
  /** null: está guardado, pero esta versión de la app no lo entiende. */
  doc: Doc | null;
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
       intent(id, revision_id, transcript, snapshot_path, selected_entity_ids, created_by, created_at),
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
    const base = docOrNull(current?.doc);
    const pending = base && pendingProposal(current?.id ?? null, row.proposal);
    const proposed = base && pending ? withProposal(base, pending) : null;
    const times = [row.created_at, row.intent[0]?.created_at, row.proposal[0]?.created_at];
    const updatedAt = times
      .filter((time): time is string => typeof time === "string")
      .reduce((latest, time) => (Date.parse(time) > Date.parse(latest) ? time : latest));
    const said = row.intent[0]?.transcript?.trim();
    return {
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      updatedAt,
      lastSaid: said ? said : null,
      version: current?.seq ?? 1,
      doc: proposed ?? base,
      pending: proposed !== null,
    };
  });
}
