import "server-only";

import { randomUUID } from "node:crypto";

import type { Op } from "@arquiagent/ops-schema";
import { readPlan } from "@arquiagent/plan-contract";
import { type Doc, docsEqual, emptyDoc } from "@arquiagent/plan-core";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { demoMode } from "../demo/flag";
import { publicSupabaseEnv } from "../env";
import { matchLibrary } from "../library/match";
import { keepComponents } from "../library/own";
import { listProducts } from "../library/store";
import type { Product } from "../library/types";
import { updatedExactlyOne } from "../projects/updates";
import { type Exchange, hasPlan } from "../sketch/prompt";
import { changesPlan, readSketch, SketchError } from "../sketch/read";
import type { AppDatabase } from "../supabase/database";
import { sketchAi, type SketchAiConfig } from "./ai";
import { docOrEmpty, readDoc, readOps } from "./doc";
import { inTrash, PlanError } from "./errors";
import { isWorking, jobOf, oneAtATime, startJob } from "./jobs";
import { learnAccepted, learnUndone } from "./learning";
import {
  changedIds,
  type IntentRow,
  pendingProposal,
  readDetails,
  type PlanMessage,
  type PlanVersion,
  type ProposalRow,
  type RevisionLink,
  standingIds,
  startsBlank,
  stillCurrent,
  toMessages,
  toVersions,
  undoTarget,
  withProposal,
} from "./state";

export { PlanError };

export type Db = SupabaseClient<AppDatabase>;

export const SKETCH_SOURCE = "sketch";
const PROPOSAL_COLUMNS =
  "id, intent_id, revision_id, resulting_revision_id, status, ops, reading, details, created_at" as const;
const INTENT_COLUMNS =
  "id, revision_id, transcript, snapshot_path, selected_entity_ids, created_by, created_at" as const;
const HISTORY_TURNS = 8;
/** Dibujos que muestra el historial. Los más antiguos siguen guardados. */
const VERSIONS_MAX = 60;

export const unavailable = (): PlanError =>
  new PlanError(
    503,
    "DB_UNAVAILABLE",
    "No pude guardar. Revise la conexión y vuelva a intentarlo.",
  );
export const changedMeanwhile = (): PlanError =>
  new PlanError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");

export interface PlanSnapshot {
  id: string;
  orgId: string;
  name: string;
  createdAt: string;
  /** Versión vigente; null si todavía no hay ninguna. */
  current: { id: string; seq: number } | null;
  /** Lo que se ve: el plano vigente más la propuesta pendiente. */
  doc: Doc;
  base: Doc;
  pendingId: string | null;
  changed: string[];
  canUndo: boolean;
  messages: PlanMessage[];
  intents: IntentRow[];
  proposals: ProposalRow[];
  revisions: RevisionLink[];
  /** Historia del plano, de la versión más nueva a la más antigua. */
  versions: PlanVersion[];
}

/**
 * Lee un plano con su conversación. null: no existe, la persona no puede verlo (RLS) o es de otra
 * organización que la de la sesión: lo que se aprende de él se guarda en la de la sesión. Lanza
 * `PlanError` si el documento guardado no se entiende o el plano está en la papelera: así tampoco se
 * puede cambiar ni exportar.
 */
export async function loadPlan(
  db: Db,
  planId: string,
  orgId: string,
): Promise<PlanSnapshot | null> {
  const [project, revisions, latest, intents, proposals] = await Promise.all([
    db
      .from("project")
      .select("id, org_id, name, created_at, trashed_at")
      .eq("id", planId)
      .eq("org_id", orgId)
      .maybeSingle(),
    db
      .from("revision")
      .select("id, seq, parent_id, based_on, created_at")
      .eq("project_id", planId)
      .eq("kind", "plan")
      .order("seq", { ascending: false }),
    db
      .from("revision")
      .select("id, seq, doc")
      .eq("project_id", planId)
      .eq("kind", "plan")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("intent")
      .select(INTENT_COLUMNS)
      .eq("project_id", planId)
      .order("created_at", { ascending: true }),
    db
      .from("proposal")
      .select(PROPOSAL_COLUMNS)
      .eq("project_id", planId)
      .eq("source", SKETCH_SOURCE)
      .order("created_at", { ascending: true }),
  ]);
  const failed = [project, revisions, latest, intents, proposals].find((result) => result.error);
  if (failed) throw unavailable();
  if (!project.data) return null;
  if (project.data.trashed_at) throw inTrash();

  const current = latest.data ? { id: latest.data.id, seq: latest.data.seq } : null;
  const base = docOrEmpty(latest.data?.doc);
  const intentRows = intents.data ?? [];
  const proposalRows = proposals.data ?? [];
  const pending = pendingProposal(current?.id ?? null, proposalRows);
  const proposed = pending ? withProposal(base, pending) : null;
  const pendingId = proposed && pending ? pending.id : null;
  return {
    id: project.data.id,
    orgId: project.data.org_id,
    name: project.data.name,
    createdAt: project.data.created_at,
    current,
    base,
    doc: proposed ?? base,
    pendingId,
    changed: proposed ? changedIds(base, proposed) : [],
    canUndo: pendingId !== null || (await previousDrawn(db, revisions.data ?? [])) !== null,
    messages: toMessages(intentRows, proposalRows, revisions.data ?? [], pendingId),
    intents: intentRows,
    proposals: proposalRows,
    revisions: revisions.data ?? [],
    versions: toVersions(intentRows, proposalRows, revisions.data ?? []),
  };
}

/** Para lo que lee un plano sin `loadPlan`: lanza el aviso si no se puede ver o está en la papelera. */
export async function requireListed(db: Db, planId: string): Promise<void> {
  const { data, error } = await db
    .from("project")
    .select("trashed_at")
    .eq("id", planId)
    .maybeSingle();
  if (error) throw unavailable();
  if (!data) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
  if (data.trashed_at) throw inTrash();
}

/**
 * Los dibujos guardados desde la versión `from`, para el historial. Uno que no se entiende se salta:
 * no puede dejar sin historial a los demás.
 */
export async function versionDocs(
  db: Db,
  planId: string,
  from: number,
): Promise<Array<{ id: string; doc: Doc }>> {
  const { data, error } = await db
    .from("revision")
    .select("id, seq, doc")
    .eq("project_id", planId)
    .eq("kind", "plan")
    .order("seq", { ascending: false })
    .limit(VERSIONS_MAX);
  if (error) throw unavailable();
  return (data ?? []).flatMap((row) => {
    if (row.seq < from) return [];
    try {
      return [{ id: row.id, doc: readDoc(row.doc) }];
    } catch {
      return [];
    }
  });
}

export async function insertRevision(
  db: Db,
  member: Member,
  planId: string,
  row: { seq: number; parentId: string | null; doc: Doc; ops: Json; basedOn?: Json },
): Promise<string> {
  // Una versión guardada no se cambia más: si no se pudiera volver a abrir, el plano quedaría trabado.
  if (!readPlan(row.doc).ok) {
    throw new PlanError(
      422,
      "CANNOT",
      "Ese cambio deja el plano con medidas imposibles. Toque Deshacer.",
    );
  }
  const { data, error } = await db
    .from("revision")
    .insert({
      org_id: member.orgId,
      project_id: planId,
      kind: "plan",
      seq: row.seq,
      parent_id: row.parentId,
      doc: row.doc as unknown as Json,
      ops: row.ops,
      based_on: row.basedOn ?? {},
      created_by: member.userId,
    })
    .select("id")
    .single();
  // `seq` es único por plano: si otra pantalla guardó antes, esta versión ya no vale.
  if (error?.code === "23505") throw changedMeanwhile();
  if (error || !data) throw unavailable();
  return data.id;
}

/**
 * Cambia un plano. Los cambios van de a uno y nunca mientras la IA lee, así cada cual parte de lo que
 * dejó el anterior.
 */
export function changing<T>(
  db: Db,
  member: Member,
  planId: string,
  change: (plan: PlanSnapshot) => Promise<T>,
): Promise<T> {
  return oneAtATime(planId, async () => {
    if (isWorking(jobOf(planId))) {
      throw new PlanError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");
    }
    const plan = await loadPlan(db, planId, member.orgId);
    if (!plan) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
    return change(plan);
  });
}

export type Decision = "aceptar" | "deshacer";

/** Botones "Está bien" y "Deshacer". `seen`: lo que la persona tenía en pantalla (ver `viewOf`). */
export function decide(
  db: Db,
  member: Member,
  planId: string,
  decision: Decision,
  seen: string,
): Promise<void> {
  return changing(db, member, planId, async (plan) => {
    if (!stillCurrent(seen, plan)) throw changedMeanwhile();
    if (decision === "aceptar") await acceptPending(db, member, plan);
    else await undo(db, member, plan);
  });
}

/**
 * Da por buena la propuesta que está en pantalla porque la persona siguió con otra cosa (D53), y dice
 * qué versión quedó vigente. Se puede pedir dos veces: la segunda no crea otra.
 */
export function keepProposal(
  db: Db,
  member: Member,
  planId: string,
  seen: string,
): Promise<string> {
  return changing(db, member, planId, async (plan) => {
    if (!stillCurrent(seen, plan)) throw changedMeanwhile();
    return acceptPending(db, member, plan);
  });
}

/** Con una propuesta sin responder, si el archivo va con ella o sin ella. */
export type WithChange = "con" | "sin";

/**
 * La versión guardada que va en el archivo (D53). Con una propuesta sin responder hay que decir si va:
 * "con" la acepta, "sin" deja el plano y la propuesta tal como están. Sin decirlo no se exporta nada.
 * Se puede pedir dos veces: la segunda no crea otra versión.
 */
export function versionToExport(
  db: Db,
  member: Member,
  planId: string,
  seen: string,
  change: WithChange | null,
): Promise<string> {
  return changing(db, member, planId, async (plan) => {
    if (!stillCurrent(seen, plan)) throw changedMeanwhile();
    if (plan.pendingId !== null && change === null) {
      throw new PlanError(
        409,
        "PENDING",
        "Hay un cambio sin responder. Vuelva al plano y diga si el archivo va con el cambio o sin él.",
      );
    }
    if (change === "sin") {
      if (!plan.current || !hasPlan(plan.base)) {
        throw new PlanError(409, "EMPTY", "Todavía no hay un plano aceptado, sin el cambio.");
      }
      return plan.current.id;
    }
    return acceptPending(db, member, plan);
  });
}

/** Pasa la propuesta pendiente al plano: crea una versión nueva y la deja registrada. */
export async function acceptPending(
  db: Db,
  member: Member,
  plan: PlanSnapshot,
  /** `passing`: un paso en medio de algo que todavía se está armando; no va a la librería. */
  { passing = false }: { passing?: boolean } = {},
): Promise<string> {
  const pending = pendingOf(plan);
  if (!pending || !plan.current) {
    if (!plan.current) throw new PlanError(409, "EMPTY", "Todavía no hay un plano.");
    return plan.current.id;
  }
  const revisionId = await insertRevision(db, member, plan.id, {
    seq: plan.current.seq + 1,
    parentId: plan.current.id,
    doc: plan.doc,
    ops: pending.ops as Json,
  });
  const { data, error } = await db
    .from("proposal")
    .update({
      status: "accepted",
      decided_by: member.userId,
      resulting_revision_id: revisionId,
    })
    .eq("id", pending.id)
    .eq("status", "pending")
    .select("id");
  // El plano ya quedó guardado; si falló la marca, la propuesta queda vieja y no se vuelve a ofrecer.
  if (error || !updatedExactlyOne(data)) {
    console.error(JSON.stringify({ event: "proposal_mark_failed", proposal_id: pending.id }));
  }
  await learnAccepted(member.orgId, plan, pending, revisionId);
  if (passing) return revisionId;
  await keepComponents(db, member, {
    before: plan.base,
    after: plan.doc,
    ops: readOps(pending.ops) ?? [],
    // Una orden (botón o frase) la dio la persona; lo demás lo leyó la IA de un croquis o un mensaje.
    tag: readDetails(pending.details).order ? "own" : "ai",
  });
  return revisionId;
}

/**
 * Versión a la que vuelve "Deshacer". La hoja en blanco con que parte todo plano no cuenta: con un
 * toque de más se perdería de vista el plano entero. Desde el historial sí se puede volver a ella.
 */
async function previousDrawn(db: Db, revisions: readonly RevisionLink[]): Promise<string | null> {
  const target = undoTarget(revisions);
  if (target === null || !startsBlank(revisions, target)) return target;
  const { data, error } = await db.from("revision").select("doc").eq("id", target).maybeSingle();
  if (error || !data) throw unavailable();
  return docsEqual(docOrEmpty(data.doc), emptyDoc()) ? null : target;
}

/** Deshace lo último: descarta la propuesta, o vuelve a la versión anterior creando otra. */
async function undo(db: Db, member: Member, plan: PlanSnapshot): Promise<void> {
  if (plan.pendingId !== null) {
    await discard(db, member, plan.pendingId);
    return learnUndone(member.orgId, pendingOf(plan) ?? undefined);
  }
  const target = await previousDrawn(db, plan.revisions);
  if (target === null || !plan.current) {
    throw new PlanError(409, "NOTHING_TO_UNDO", "No hay nada más que deshacer.");
  }
  await copyVersion(db, member, plan, plan.current, target, "undo");
  const undone = plan.current.id;
  await learnUndone(
    member.orgId,
    plan.proposals.find((row) => row.resulting_revision_id === undone),
  );
}

/** Descarta la propuesta pendiente. El plano guardado no cambia. */
export async function discard(db: Db, member: Member, proposalId: string): Promise<void> {
  const { data, error } = await db
    .from("proposal")
    .update({ status: "rejected", decided_by: member.userId })
    .eq("id", proposalId)
    .eq("status", "pending")
    .select("id");
  if (error) throw unavailable();
  if (!updatedExactlyOne(data)) throw changedMeanwhile();
}

/** Guarda una versión nueva igual a una anterior. La anterior no se toca. */
async function copyVersion(
  db: Db,
  member: Member,
  plan: PlanSnapshot,
  current: { id: string; seq: number },
  sourceId: string,
  how: "undo" | "restore",
): Promise<void> {
  const { data, error } = await db.from("revision").select("doc").eq("id", sourceId).maybeSingle();
  if (error || !data) throw unavailable();
  await insertRevision(db, member, plan.id, {
    seq: current.seq + 1,
    parentId: current.id,
    doc: docOrEmpty(data.doc),
    ops: [],
    basedOn: how === "restore" ? { plan: sourceId, restored: true } : { plan: sourceId },
  });
}

/**
 * Vuelve a una versión de la historia creando una nueva igual a ella; ninguna se borra. La propuesta
 * que estaba en pantalla se descarta: la persona eligió otra cosa.
 */
export function restoreVersion(
  db: Db,
  member: Member,
  planId: string,
  revisionId: string,
  seen: string,
): Promise<void> {
  return changing(db, member, planId, async (plan) => {
    if (!stillCurrent(seen, plan)) throw changedMeanwhile();
    if (!plan.current || !plan.revisions.some((revision) => revision.id === revisionId)) {
      throw new PlanError(404, "NOT_FOUND", "Esa versión no existe.");
    }
    const { pendingId } = plan;
    if (revisionId === plan.current.id) {
      if (pendingId === null) {
        throw new PlanError(409, "SAME_VERSION", "Ya está viendo esa versión.");
      }
      return discard(db, member, pendingId);
    }
    await copyVersion(db, member, plan, plan.current, revisionId, "restore");
    if (pendingId === null) return;
    // La versión ya quedó guardada; sin la marca, la propuesta igual no se vuelve a ofrecer.
    await discard(db, member, pendingId).catch(() => {
      console.error(JSON.stringify({ event: "proposal_mark_failed", proposal_id: pendingId }));
    });
  });
}

/** Crea el plano en blanco. Su primera versión nace con el primer mensaje. */
export async function createPlan(db: Db, member: Member, name: string): Promise<string> {
  const { data, error } = await db
    .from("project")
    .insert({ org_id: member.orgId, name, created_by: member.userId, settings: {} })
    .select("id")
    .single();
  if (error?.code === "42501") {
    throw new PlanError(403, "FORBIDDEN", "Su cuenta no puede crear planos.");
  }
  if (error || !data) throw unavailable();
  return data.id;
}

export interface NewMessage {
  said: string;
  /** Foto JPEG ya validada. */
  photo: Uint8Array | null;
  /** Lo que la persona tenía en pantalla. null: es el primer mensaje de un plano nuevo. */
  seen: string | null;
  /** Propuesta cuya pregunta responde este mensaje; sin ella, es una corrección nueva. */
  answers?: string | null;
  /** Ids de lo que tenía elegido. */
  about?: readonly string[];
}

/**
 * Guarda lo que dijo el arquitecto y deja a la IA leyéndolo. Seguir corrigiendo da por buena la
 * propuesta que estaba en pantalla (D53). Responder una pregunta no: la propuesta sigue pendiente y
 * lo nuevo se le suma.
 */
export function sendMessage(
  db: Db,
  member: Member,
  planId: string,
  message: NewMessage,
): Promise<void> {
  return changing(db, member, planId, async (plan) => {
    const { seen, answers = null } = message;
    if (seen === null ? plan.messages.length > 0 : !stillCurrent(seen, plan)) {
      throw changedMeanwhile();
    }
    if (answers !== null && answers !== plan.proposals.at(-1)?.id) throw changedMeanwhile();
    const reader = await readerFor(db, member, planId);
    const pending = answers === null ? null : pendingOf(plan);
    let revisionId: string;
    if (!plan.current) {
      revisionId = await insertRevision(db, member, planId, {
        seq: 1,
        parentId: null,
        doc: emptyDoc(),
        ops: [],
      });
    } else if (answers !== null) {
      revisionId = plan.current.id;
    } else {
      revisionId = await acceptPending(db, member, plan);
    }
    const intent = await insertIntent(db, member, planId, {
      revisionId,
      said: message.said,
      photoPath: message.photo ? await savePhoto(db, member, planId, message.photo) : null,
      selected: standingIds(plan.doc, message.about ?? []),
    });
    startReading(reader, member, plan, {
      intent,
      photo: message.photo,
      pending,
      history: historyOf(plan.messages),
    });
  });
}

/** Vuelve a leer el último mensaje, si quedó sin respuesta. */
export function retryLast(db: Db, member: Member, planId: string): Promise<void> {
  return changing(db, member, planId, async (plan) => {
    const last = plan.intents.at(-1);
    if (!last || !plan.current || plan.proposals.some((row) => row.intent_id === last.id)) {
      throw new PlanError(409, "NOTHING_TO_RETRY", "Ese mensaje ya tiene respuesta.");
    }
    const reader = await readerFor(db, member, planId);
    // La respuesta va sobre la versión del mensaje y la guarda quien lo mandó. Si el plano cambió o
    // reintenta otra persona, el mismo mensaje se guarda de nuevo para la versión de ahora.
    const fits = last.revision_id === plan.current.id && last.created_by === member.userId;
    const intent = fits
      ? last
      : await insertIntent(db, member, planId, {
          revisionId: plan.current.id,
          said: last.transcript ?? "",
          photoPath: last.snapshot_path,
          selected: standingIds(plan.doc, last.selected_entity_ids),
        });
    startReading(reader, member, plan, {
      intent,
      photo: null,
      // Con una propuesta en pantalla, el mensaje sin respuesta era la respuesta a su pregunta.
      pending: pendingOf(plan),
      history: historyOf(plan.messages.slice(0, -1)),
    });
  });
}

export const pendingOf = (plan: PlanSnapshot): ProposalRow | null =>
  plan.proposals.find((row) => row.id === plan.pendingId) ?? null;

export async function savePhoto(
  db: Db,
  member: Member,
  planId: string,
  photo: Uint8Array,
): Promise<string> {
  const path = `${member.orgId}/${planId}/croquis-${randomUUID()}.jpg`;
  const { error } = await db.storage
    .from("sources")
    .upload(path, photo, { contentType: "image/jpeg", upsert: false });
  if (error) throw new PlanError(503, "PHOTO_FAILED", "No pude guardar la foto. Intente de nuevo.");
  return path;
}

export async function insertIntent(
  db: Db,
  member: Member,
  planId: string,
  row: { revisionId: string; said: string; photoPath: string | null; selected?: string[] },
): Promise<IntentRow> {
  const { data, error } = await db
    .from("intent")
    .insert({
      org_id: member.orgId,
      project_id: planId,
      revision_id: row.revisionId,
      surface: "plan",
      transcript: row.said,
      snapshot_path: row.photoPath,
      ...(row.selected ? { selected_entity_ids: row.selected } : {}),
      created_by: member.userId,
    })
    .select(INTENT_COLUMNS)
    .single();
  if (error || !data) throw unavailable();
  return data;
}

interface Reader {
  config: SketchAiConfig;
  db: Db;
}

/** Lo que hace falta para leer. Se pide antes de guardar: si falta algo, no queda nada a medias. */
async function readerFor(db: Db, member: Member, planId: string): Promise<Reader> {
  const config = await readerConfig({ orgId: member.orgId, projectId: planId });
  if (!config) {
    throw new PlanError(503, "AI_NOT_CONFIGURED", "Falta conectar la IA en el computador.");
  }
  return { config, db: await detachedClient(db) };
}

async function readerConfig(meta: {
  orgId: string;
  projectId: string;
}): Promise<SketchAiConfig | null> {
  if (demoMode() && process.env.NODE_ENV !== "production") {
    const { demoReader } = await import("../demo/ai");
    const canned = demoReader();
    if (canned) return canned;
  }
  return sketchAi(meta);
}

interface Reading {
  intent: IntentRow;
  /** Foto recién mandada; null: se usa la última guardada. */
  photo: Uint8Array | null;
  /** Propuesta que sigue sin aceptar y a la que se le suma lo nuevo. null: ya es parte del plano. */
  pending: ProposalRow | null;
  history: Exchange[];
}

/** Deja a la IA leyendo en el servidor; la respuesta queda guardada como propuesta pendiente. */
function startReading(
  { config, db }: Reader,
  member: Member,
  plan: PlanSnapshot,
  { intent, photo, pending, history }: Reading,
): void {
  // Lo que se guarda tiene que poder aplicarse sobre la versión del mensaje: si la propuesta anterior
  // no se aceptó, sus operaciones van primero.
  const saved = pending ? plan.base : plan.doc;
  const earlier = pending ? (readOps(pending.ops) ?? []) : [];
  const photoPath = [...plan.intents, intent].findLast((row) => row.snapshot_path)?.snapshot_path;
  startJob(plan.id, async (onStep) => {
    const started = Date.now();
    const bytes = photo ?? (photoPath ? await downloadPhoto(db, photoPath) : null);
    const result = await readSketch(
      {
        doc: plan.doc,
        said: intent.transcript ?? "",
        ...(bytes
          ? {
              image: {
                mediaType: "image/jpeg" as const,
                base64: Buffer.from(bytes).toString("base64"),
              },
            }
          : {}),
        about: standingIds(plan.doc, intent.selected_entity_ids),
        lessons: await learnedNotes(db, member.orgId),
        history,
      },
      {
        ai: config.ai,
        model: config.model,
        effort: config.effort,
        onStep,
        ...(config.check ? { check: config.check } : {}),
      },
    );
    const matched = matchLibrary(plan.doc, result.ops, await productsFor(db, member, result.ops));
    const { error } = await db.from("proposal").insert({
      org_id: member.orgId,
      project_id: plan.id,
      revision_id: intent.revision_id,
      intent_id: intent.id,
      source: SKETCH_SOURCE,
      ops: (changesPlan(saved, result) ? [...earlier, ...matched.ops] : []) as unknown as Json,
      question: (result.questions[0] ?? null) as unknown as Json,
      reading: [result.understood, matched.said].filter(Boolean).join(" "),
      details: {
        measurements: result.measurements,
        assumptions: result.assumptions,
        questions: result.questions,
        warnings: result.warnings,
        lessons: result.lessons,
        repairs: result.repairs,
      } as unknown as Json,
      model: result.model,
      latency_ms: Date.now() - started,
    });
    if (error) {
      console.error(JSON.stringify({ event: "proposal_insert_failed", code: error.code }));
      throw new SketchError("AI_UNAVAILABLE", "No pude guardar la respuesta. Vuelva a intentarlo.");
    }
    if (pending) await supersede(db, member, pending.id);
  });
}

/** La librería, si hay piezas nuevas que buscar en ella. Si no contesta, la lectura sigue sin ella. */
async function productsFor(db: Db, member: Member, ops: readonly Op[]): Promise<Product[]> {
  if (!ops.some((op) => op.op === "equipment.place")) return [];
  return listProducts(db, member).catch(() => {
    console.error(JSON.stringify({ event: "library_unavailable" }));
    return [];
  });
}

/** Marca la propuesta que otra reemplazó. Si falla no importa: solo vale la última. */
export async function supersede(db: Db, member: Member, proposalId: string): Promise<void> {
  const { data, error } = await db
    .from("proposal")
    .update({ status: "superseded", decided_by: member.userId })
    .eq("id", proposalId)
    .eq("status", "pending")
    .select("id");
  if (error || !updatedExactlyOne(data)) {
    console.error(JSON.stringify({ event: "proposal_mark_failed", proposal_id: proposalId }));
  }
}

/**
 * Cliente para seguir trabajando después de responder: usa la sesión de quien pidió la lectura, no
 * una clave de servicio, así que las reglas de la base se siguen aplicando.
 */
async function detachedClient(db: Db): Promise<Db> {
  if (demoMode()) return db;
  const { data } = await db.auth.getSession();
  let session = data.session;
  const left = (session?.expires_at ?? 0) * 1000 - Date.now();
  if (left < 10 * 60_000) session = (await db.auth.refreshSession()).data.session;
  if (!session) throw new PlanError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const { url, anonKey } = publicSupabaseEnv();
  return createClient<AppDatabase>(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function downloadPhoto(db: Db, path: string): Promise<Uint8Array> {
  const { data, error } = await db.storage.from("sources").download(path);
  if (error || !data) {
    throw new SketchError("AI_UNAVAILABLE", "No pude abrir la foto. Vuelva a intentarlo.");
  }
  return new Uint8Array(await data.arrayBuffer());
}

export interface LearnedNote {
  id: string;
  text: string;
}

export async function learnedNotes(db: Db, orgId: string): Promise<string[]> {
  return (await listLearned(db, orgId)).map((note) => note.text);
}

export async function listLearned(db: Db, orgId: string): Promise<LearnedNote[]> {
  const { data, error } = await db
    .from("learned_note")
    .select("id, text")
    .eq("org_id", orgId)
    .order("created_at", { ascending: true });
  if (error) throw unavailable();
  return data ?? [];
}

function historyOf(messages: readonly PlanMessage[]): Exchange[] {
  return messages.slice(-HISTORY_TURNS).map((message) => ({
    said: message.said || "(mandó la foto sin explicación)",
    answered: message.reply
      ? [
          message.reply.understood,
          ...message.reply.details.questions.map((question) => question.text),
          ...(message.reply.outcome === "undone" ? ["(el arquitecto deshizo este cambio)"] : []),
        ].join(" ")
      : "(no alcancé a responder)",
  }));
}
