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

/** Un plano de la lista, con la última versión que quedó guardada. */
export interface ListedPlan extends PlanCard {
  /** null: todavía no tiene ninguna versión. Su `doc` no incluye la propuesta pendiente. */
  saved: { id: string; at: string; doc: Doc | null } | null;
}

export interface TrashedPlan extends ListedPlan {
  trashedAt: string;
  /** Nadie guardó nada en él: es lo único que la base deja borrar para siempre (R-3). */
  empty: boolean;
}

export const MAX_PLANS = 60;

interface EmbeddedRow {
  id: string;
  name: string;
  created_at: string;
  settings: unknown;
  trashed_at: string | null;
  revision: Array<{ id: string; seq: number; doc: unknown; created_at: string }>;
  intent: IntentRow[];
  proposal: ProposalRow[];
}

/** Planos de la organización, del más nuevo al más antiguo, con lo último de cada uno. */
export async function listPlans(db: Db): Promise<ListedPlan[]> {
  const { data, error } = await latestOfEach(db)
    .is("trashed_at", null)
    .order("created_at", { ascending: false })
    .overrideTypes<EmbeddedRow[], { merge: false }>();
  if (error) throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar los planos.");
  return data.map(cardOf);
}

/** Lo que está en la papelera, lo último que se mandó primero. */
export async function listTrash(db: Db): Promise<TrashedPlan[]> {
  const { data, error } = await latestOfEach(db)
    .not("trashed_at", "is", null)
    .order("trashed_at", { ascending: false })
    .overrideTypes<EmbeddedRow[], { merge: false }>();
  if (error) throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar la papelera.");
  return data.map((row) => ({
    ...cardOf(row),
    trashedAt: row.trashed_at ?? row.created_at,
    empty: row.revision.length === 0 && !hasBackground(row.settings),
  }));
}

/** Un fondo subido queda en el almacenamiento, que la app no puede borrar. */
export const hasBackground = (settings: unknown): boolean =>
  typeof settings === "object" && settings !== null && "background" in settings;

function latestOfEach(db: Db) {
  return db
    .from("project")
    .select(
      `id, name, created_at, settings, trashed_at,
       revision(id, seq, doc, created_at),
       intent(id, revision_id, transcript, snapshot_path, selected_entity_ids, created_by, created_at),
       proposal(id, intent_id, revision_id, status, ops, reading, details, created_at)`,
    )
    .eq("revision.kind", "plan")
    .eq("proposal.source", SKETCH_SOURCE)
    .order("seq", { referencedTable: "revision", ascending: false })
    .order("created_at", { referencedTable: "intent", ascending: false })
    .order("created_at", { referencedTable: "proposal", ascending: false })
    .limit(MAX_PLANS)
    .limit(1, { referencedTable: "revision" })
    .limit(1, { referencedTable: "intent" })
    .limit(1, { referencedTable: "proposal" });
}

function cardOf(row: EmbeddedRow): ListedPlan {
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
    saved: current ? { id: current.id, at: current.created_at, doc: base } : null,
  };
}
