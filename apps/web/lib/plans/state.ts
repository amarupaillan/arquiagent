import { apply, canonicalJson, type Doc } from "@arquiagent/plan-core";
import { Command, View } from "@arquiagent/plan-contract";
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
  created_at?: string;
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
  /** Lo que tenía elegido al decirlo. */
  selected_entity_ids: string[];
  created_by: string | null;
  created_at: string;
}

const CheckSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), actual: z.number() }),
  z.object({ status: z.literal("mismatch"), actual: z.number() }),
  z.object({ status: z.literal("unchecked") }),
]);

/** Órdenes que dieron origen a una propuesta, si no la escribió la IA. */
const OrderSchema = z.object({
  commands: z.array(Command).min(1),
  view: View,
  /**
   * `button`: los toques siguientes sobre la misma pieza se suman a esta propuesta. `hand`: un gesto
   * del diseñador, que se deshace solo.
   */
  source: z.enum(["button", "hand", "phrase"]),
});
export type Order = z.infer<typeof OrderSchema>;

export const DetailsSchema = z.object({
  measurements: z.array(MeasurementSchema.extend({ check: CheckSchema })).catch([]),
  assumptions: z.array(z.string()).catch([]),
  questions: z.array(QuestionSchema).catch([]),
  warnings: z.array(z.string()).catch([]),
  lessons: z.array(z.string()).catch([]),
  order: OrderSchema.optional().catch(undefined),
  /** Anotación de la frase que la originó (ver `learning.ts`). */
  correction_id: z.uuid().optional().catch(undefined),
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

const CHANGING = [
  "walls",
  "openings",
  "spaces",
  "ceilings",
  "soffits",
  "equipment",
  "elements",
  "dimensions",
  "notes",
] as const;

/** De esas piezas, las que están en el plano. */
export const standingIds = (doc: Doc, ids: readonly string[]): string[] =>
  ids.filter((id) => CHANGING.some((key) => Object.hasOwn(doc[key], id)));

/** Ids de lo que cambió o es nuevo entre dos versiones: en la pantalla van en azul. */
export function changedIds(before: Doc, after: Doc): string[] {
  const ids: string[] = [];
  for (const key of CHANGING) {
    const old: Record<string, unknown> = before[key];
    for (const [id, entity] of Object.entries(after[key])) {
      if (!Object.hasOwn(old, id) || canonicalJson(old[id]) !== canonicalJson(entity)) ids.push(id);
    }
  }
  return ids;
}

/**
 * Versión a la que vuelve "Deshacer". Se recorre la historia como una pila: un cambio agrega y
 * deshacer saca. Una versión que copia a otra (`based_on.plan`) es un deshacer si copia justo a la
 * anterior de la pila; si copia a cualquier otra, o viene marcada como restaurada, alguien volvió a
 * esa versión, y eso es un cambio más: deshacerlo devuelve lo que había.
 */
export function undoTarget(revisions: readonly RevisionLink[]): string | null {
  const trail: string[] = [];
  for (const revision of [...revisions].sort((a, b) => a.seq - b.seq)) {
    const source = copiedFrom(revision);
    if (source !== null && source === trail.at(-2) && !wasRestored(revision))
      trail.splice(-2, 2, revision.id);
    else trail.push(revision.id);
  }
  return trail.at(-2) ?? null;
}

/** true: es la primera versión, o una copia suya. Solo esas pueden estar en blanco. */
export function startsBlank(revisions: readonly RevisionLink[], id: string): boolean {
  const byId = new Map(revisions.map((revision) => [revision.id, revision]));
  const seen = new Set<string>();
  let cursor = byId.get(id);
  while (cursor && !seen.has(cursor.id)) {
    if (cursor.seq === 1) return true;
    seen.add(cursor.id);
    cursor = byId.get(copiedFrom(cursor) ?? "");
  }
  return false;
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

const wasRestored = (revision: RevisionLink): boolean =>
  z.object({ restored: z.literal(true) }).safeParse(revision.based_on).success;

function copiedFrom(revision: RevisionLink): string | null {
  const parsed = z.object({ plan: z.uuid() }).safeParse(revision.based_on);
  return parsed.success ? parsed.data.plan : null;
}

export interface PlanMessage {
  id: string;
  said: string;
  hasPhoto: boolean;
  /** Ids de las piezas de que hablaba. Con un botón va vacío: el texto ya la nombra. */
  about: string[];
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
  const context: Context = { proposals, revisions, kept, pendingId };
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
    const details = readDetails(proposal?.details);
    return {
      id: intent.id,
      said: intent.transcript ?? "",
      hasPhoto: intent.snapshot_path !== null,
      about: details.order && details.order.source !== "phrase" ? [] : intent.selected_entity_ids,
      at: intent.created_at,
      reply: proposal
        ? {
            id: proposal.id,
            understood: proposal.reading ?? "",
            details,
            outcome: outcomeOf(proposal, context),
          }
        : null,
    };
  });
}

interface Context {
  proposals: readonly ProposalRow[];
  revisions: readonly RevisionLink[];
  /** Versiones de las que está hecho el plano vigente. */
  kept: ReadonlySet<string>;
  pendingId: string | null;
}

function outcomeOf(
  proposal: ProposalRow,
  context: Context,
): "pending" | "accepted" | "undone" | "info" {
  if (proposal.id === context.pendingId) return "pending";
  if (proposal.status === "rejected") return "undone";
  const decided = proposal.status === "accepted" || proposal.status === "edited";
  if (!decided) {
    if (!proposedChanges(proposal)) return "info";
    // Sus cambios siguieron en la propuesta que la reemplazó: corre la misma suerte.
    const heir = replacementOf(proposal, context.proposals);
    if (heir) return outcomeOf(heir, context);
    // Alguien volvió a otra versión sin aceptarla.
    const next = nextOf(proposal, context.revisions);
    if (next && copiedFrom(next) !== null) return "undone";
  }
  const result = resultOf(proposal, context.revisions);
  if (result === null) return decided ? "accepted" : "info";
  return context.kept.has(result) ? "accepted" : "undone";
}

/**
 * Versión que siguió a esta propuesta. Normalmente está anotada en ella. Si esa marca se perdió
 * (`proposal_mark_failed`), es la que nació de la misma versión: después de cada una hay solo una.
 */
function resultOf(proposal: ProposalRow, revisions: readonly RevisionLink[]): string | null {
  if (proposal.resulting_revision_id !== null) return proposal.resulting_revision_id;
  if (proposal.status === "accepted" || proposal.status === "edited") return null;
  return nextOf(proposal, revisions)?.id ?? null;
}

const nextOf = (
  proposal: ProposalRow,
  revisions: readonly RevisionLink[],
): RevisionLink | undefined =>
  revisions.find((revision) => revision.parent_id === proposal.revision_id);

/** Una versión guardada, para la historia del plano. */
export interface PlanVersion {
  id: string;
  seq: number;
  at?: string;
  /** Lo que pidió el arquitecto. Si es una copia, lo de la versión copiada. */
  said: string;
  /** Lo que se hizo, en palabras de la app. Vacío si no se sabe. */
  did: string;
  /** `start`: la primera, en blanco. `undo`: copia de una anterior (`copyOf`). */
  kind: "change" | "undo" | "start";
  copyOf: string | null;
  /** El plano vigente está hecho de esta versión: no se deshizo. */
  standing: boolean;
  current: boolean;
}

/** Todas las versiones, de la más nueva a la más antigua. */
export function toVersions(
  intents: readonly IntentRow[],
  proposals: readonly ProposalRow[],
  revisions: readonly RevisionLink[],
): PlanVersion[] {
  const kept = standing(revisions);
  const current = latest(revisions);
  const said = new Map<string, Told>();
  const versions: PlanVersion[] = [];
  for (const revision of [...revisions].sort((a, b) => a.seq - b.seq)) {
    const copyOf = copiedFrom(revision);
    said.set(
      revision.id,
      copyOf === null
        ? askedFor(revision.id, intents, proposals, revisions)
        : (said.get(copyOf) ?? UNTOLD),
    );
    versions.unshift({
      id: revision.id,
      seq: revision.seq,
      ...(revision.created_at === undefined ? {} : { at: revision.created_at }),
      ...(said.get(revision.id) ?? UNTOLD),
      kind: copyOf !== null ? "undo" : revision.parent_id === null ? "start" : "change",
      copyOf,
      standing: kept.has(revision.id),
      current: revision.id === current?.id,
    });
  }
  return versions;
}

type Told = Pick<PlanVersion, "said" | "did">;
const UNTOLD: Told = { said: "", did: "" };

/**
 * El mensaje que dio origen a una versión (el primero, si después hubo preguntas y respuestas) y lo
 * que se hizo al final.
 */
function askedFor(
  revisionId: string,
  intents: readonly IntentRow[],
  proposals: readonly ProposalRow[],
  revisions: readonly RevisionLink[],
): Told {
  const accepted = proposals.findLast(
    (row) =>
      row.status !== "rejected" && proposedChanges(row) && resultOf(row, revisions) === revisionId,
  );
  if (!accepted) return UNTOLD;
  let first = accepted;
  for (const row of proposals.slice(0, proposals.indexOf(accepted)).reverse()) {
    if (row.revision_id !== accepted.revision_id) break;
    if (row.status === "rejected" || !proposedChanges(row)) break;
    first = row;
  }
  return {
    said: intents.find((intent) => intent.id === first.intent_id)?.transcript ?? "",
    did: accepted.reading ?? "",
  };
}
