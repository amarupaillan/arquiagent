import { apply, canonicalJson, type Doc } from "@arquiagent/plan-core";
import { z } from "zod";

import { MeasurementSchema, QuestionSchema } from "../sketch/reply";
import { readOps } from "./doc";

/**
 * Estado de un plano a partir de las filas de la base. Reglas:
 * - La versión vigente es la revisión con `seq` más alto. Nunca se edita: todo cambio crea otra.
 * - La respuesta de la IA es una propuesta pendiente sobre la versión vigente. Se ve en azul y
 *   recién pasa al plano cuando la persona la acepta (o sigue corrigiendo sobre ella).
 * - Responder una pregunta no acepta nada: la lectura nueva trae las operaciones pendientes más las
 *   suyas, sobre la misma versión, y reemplaza a la anterior (`superseded`).
 */

export interface RevisionLink {
  id: string;
  seq: number;
  parent_id: string | null;
  based_on: unknown;
}

export interface ProposalRow {
  id: string;
  intent_id: string | null;
  revision_id: string;
  status: "pending" | "accepted" | "edited" | "rejected" | "superseded";
  /** Versión que creó al aceptarse. */
  resulting_revision_id: string | null;
  ops: unknown;
  reading: string | null;
  details: unknown;
  created_at: string;
}

export interface IntentRow {
  id: string;
  revision_id: string;
  transcript: string | null;
  snapshot_path: string | null;
  created_by: string | null;
  created_at: string;
}

const CheckSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), actual: z.number() }),
  z.object({ status: z.literal("mismatch"), actual: z.number() }),
  z.object({ status: z.literal("unchecked") }),
]);

export const DetailsSchema = z.object({
  measurements: z.array(MeasurementSchema.extend({ check: CheckSchema })).catch([]),
  assumptions: z.array(z.string()).catch([]),
  questions: z.array(QuestionSchema).catch([]),
  warnings: z.array(z.string()).catch([]),
  lessons: z.array(z.string()).catch([]),
});
export type ReplyDetails = z.infer<typeof DetailsSchema>;

const NO_DETAILS: ReplyDetails = {
  measurements: [],
  assumptions: [],
  questions: [],
  warnings: [],
  lessons: [],
};

export function readDetails(raw: unknown): ReplyDetails {
  const parsed = DetailsSchema.safeParse(raw);
  return parsed.success ? parsed.data : NO_DETAILS;
}

/**
 * La propuesta que está esperando decisión, si la hay: la última, si sigue al día. `proposals` va de
 * la más antigua a la más nueva. Sigue en pantalla aunque haya un mensaje posterior sin respuesta:
 * solo puede ser la respuesta a una pregunta, porque una corrección la habría aceptado antes.
 */
export function pendingProposal(
  currentRevisionId: string | null,
  proposals: readonly ProposalRow[],
): ProposalRow | null {
  const proposal = proposals.at(-1);
  if (!proposal || proposal.status !== "pending") return null;
  if (proposal.revision_id !== currentRevisionId) return null;
  return proposedChanges(proposal) ? proposal : null;
}

const proposedChanges = (proposal: ProposalRow): boolean =>
  (readOps(proposal.ops)?.length ?? 0) > 0;

/** La propuesta que siguió a esta sobre la misma versión. */
const replacementOf = (
  proposal: ProposalRow,
  proposals: readonly ProposalRow[],
): ProposalRow | undefined =>
  proposals
    .slice(proposals.indexOf(proposal) + 1)
    .find((row) => row.revision_id === proposal.revision_id);

/** Lo que se ve en la pantalla: una versión y, si hay, la propuesta en azul encima. */
export const viewOf = (revisionId: string | null, pendingId: string | null): string =>
  `${revisionId ?? ""}|${pendingId ?? ""}`;

/**
 * true si lo que la persona tenía en pantalla sigue siendo lo último. También vale si esa misma
 * propuesta ya se aceptó (por ejemplo, al exportar): el plano vigente es justo lo que está viendo.
 */
export function stillCurrent(
  seen: string,
  now: {
    current: { id: string } | null;
    pendingId: string | null;
    proposals: readonly ProposalRow[];
  },
): boolean {
  const revisionId = now.current?.id ?? null;
  if (seen === viewOf(revisionId, now.pendingId)) return true;
  if (revisionId === null || now.pendingId !== null) return false;
  return now.proposals.some(
    (row) =>
      row.status === "accepted" &&
      row.resulting_revision_id === revisionId &&
      seen === viewOf(row.revision_id, row.id),
  );
}

/** Aplica la propuesta sobre el plano vigente. null: ya no se puede aplicar. */
export function withProposal(doc: Doc, proposal: ProposalRow): Doc | null {
  const ops = readOps(proposal.ops);
  if (ops === null) return null;
  const applied = apply(doc, ops);
  return applied.ok ? applied.value : null;
}

/** Ids de lo que cambió o es nuevo entre dos versiones: en la pantalla van en azul. */
export function changedIds(before: Doc, after: Doc): string[] {
  const ids: string[] = [];
  for (const key of ["walls", "openings", "soffits", "equipment", "dimensions", "notes"] as const) {
    const old: Record<string, unknown> = before[key];
    for (const [id, entity] of Object.entries(after[key])) {
      if (!Object.hasOwn(old, id) || canonicalJson(old[id]) !== canonicalJson(entity)) ids.push(id);
    }
  }
  return ids;
}

/**
 * Versión a la que vuelve "Deshacer". Una versión creada al deshacer copia a otra (`based_on.plan`):
 * el siguiente deshacer parte de esa copia, para no rebotar entre las dos últimas.
 */
export function undoTarget(revisions: readonly RevisionLink[]): string | null {
  const byId = new Map(revisions.map((revision) => [revision.id, revision]));
  let cursor = latest(revisions);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    const source = copiedFrom(cursor);
    if (source === null) return cursor.parent_id;
    cursor = byId.get(source);
  }
  return null;
}

/** Versiones de las que está hecho el plano vigente. Lo que se deshizo queda fuera. */
function standing(revisions: readonly RevisionLink[]): Set<string> {
  const byId = new Map(revisions.map((revision) => [revision.id, revision]));
  const ids = new Set<string>();
  let cursor = latest(revisions);
  while (cursor && !ids.has(cursor.id)) {
    ids.add(cursor.id);
    cursor = byId.get(copiedFrom(cursor) ?? cursor.parent_id ?? "");
  }
  return ids;
}

const latest = (revisions: readonly RevisionLink[]): RevisionLink | undefined =>
  [...revisions].sort((a, b) => b.seq - a.seq)[0];

function copiedFrom(revision: RevisionLink): string | null {
  const parsed = z.object({ plan: z.uuid() }).safeParse(revision.based_on);
  return parsed.success ? parsed.data.plan : null;
}

export interface PlanMessage {
  id: string;
  said: string;
  hasPhoto: boolean;
  at: string;
  reply: {
    /** Id de la propuesta: va en `answers` cuando el mensaje siguiente la responde. */
    id: string;
    understood: string;
    details: ReplyDetails;
    /** Qué pasó con los cambios que propuso. "info": no proponía cambios. */
    outcome: "pending" | "accepted" | "undone" | "info";
  } | null;
}

export function toMessages(
  intents: readonly IntentRow[],
  proposals: readonly ProposalRow[],
  revisions: readonly RevisionLink[],
  pendingId: string | null,
): PlanMessage[] {
  const byIntent = new Map(proposals.map((proposal) => [proposal.intent_id, proposal]));
  const kept = standing(revisions);
  // Reintentar puede guardar de nuevo el mismo mensaje: el que quedó sin respuesta no se repite.
  const shown = intents.filter((intent, index) => {
    const next = intents[index + 1];
    return (
      byIntent.has(intent.id) ||
      next?.transcript !== intent.transcript ||
      next.snapshot_path !== intent.snapshot_path
    );
  });
  return shown.map((intent) => {
    const proposal = byIntent.get(intent.id);
    return {
      id: intent.id,
      said: intent.transcript ?? "",
      hasPhoto: intent.snapshot_path !== null,
      at: intent.created_at,
      reply: proposal
        ? {
            id: proposal.id,
            understood: proposal.reading ?? "",
            details: readDetails(proposal.details),
            outcome: outcomeOf(proposal, proposals, kept, pendingId),
          }
        : null,
    };
  });
}

function outcomeOf(
  proposal: ProposalRow,
  proposals: readonly ProposalRow[],
  kept: ReadonlySet<string>,
  pendingId: string | null,
): "pending" | "accepted" | "undone" | "info" {
  if (proposal.id === pendingId) return "pending";
  if (proposal.status === "accepted" || proposal.status === "edited") {
    const result = proposal.resulting_revision_id;
    return result === null || kept.has(result) ? "accepted" : "undone";
  }
  if (proposal.status === "rejected") return "undone";
  // Sus cambios siguieron en la propuesta que la reemplazó: corre la misma suerte.
  const heir = proposedChanges(proposal) ? replacementOf(proposal, proposals) : undefined;
  return heir ? outcomeOf(heir, proposals, kept, pendingId) : "info";
}
