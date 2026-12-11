import "server-only";

import { randomUUID } from "node:crypto";

import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { publicSupabaseEnv } from "../env";
import { updatedExactlyOne } from "../projects/updates";
import type { Exchange } from "../sketch/prompt";
import { changesPlan, readSketch, SketchError } from "../sketch/read";
import type { AppDatabase } from "../supabase/database";
import { sketchAi } from "./ai";
import { docOrEmpty } from "./doc";
import { isWorking, jobOf, startJob } from "./jobs";
import {
  changedIds,
  type IntentRow,
  pendingProposal,
  type PlanMessage,
  type ProposalRow,
  type RevisionLink,
  toMessages,
  undoTarget,
  withProposal,
} from "./state";

export type Db = SupabaseClient<AppDatabase>;

export const SKETCH_SOURCE = "sketch";
const PROPOSAL_COLUMNS =
  "id, intent_id, revision_id, resulting_revision_id, status, ops, reading, details, created_at" as const;
const INTENT_COLUMNS = "id, revision_id, transcript, snapshot_path, created_at" as const;
const HISTORY_TURNS = 8;

/** Error con un mensaje que la persona puede leer y el código HTTP que corresponde. */
export class PlanError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PlanError";
    this.status = status;
    this.code = code;
  }
}

const unavailable = (): PlanError =>
  new PlanError(
    503,
    "DB_UNAVAILABLE",
    "No pude guardar. Revise la conexión y vuelva a intentarlo.",
  );
const changedMeanwhile = (): PlanError =>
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
}

/** Lee un plano con su conversación. null: no existe o la persona no puede verlo (RLS). */
export async function loadPlan(db: Db, planId: string): Promise<PlanSnapshot | null> {
  const [project, revisions, latest, intents, proposals] = await Promise.all([
    db.from("project").select("id, org_id, name, created_at").eq("id", planId).maybeSingle(),
    db
      .from("revision")
      .select("id, seq, parent_id, based_on")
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

  const current = latest.data ? { id: latest.data.id, seq: latest.data.seq } : null;
  const base = docOrEmpty(latest.data?.doc);
  const intentRows = intents.data ?? [];
  const proposalRows = proposals.data ?? [];
  const pending = pendingProposal(current?.id ?? null, intentRows, proposalRows);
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
    canUndo: pendingId !== null || undoTarget(revisions.data ?? []) !== null,
    messages: toMessages(intentRows, proposalRows, revisions.data ?? [], pendingId),
    intents: intentRows,
    proposals: proposalRows,
    revisions: revisions.data ?? [],
  };
}

async function insertRevision(
  db: Db,
  member: Member,
  planId: string,
  row: { seq: number; parentId: string | null; doc: Doc; ops: Json; basedOn?: string },
): Promise<string> {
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
      based_on: row.basedOn ? { plan: row.basedOn } : {},
      created_by: member.userId,
    })
    .select("id")
    .single();
  // `seq` es único por plano: si otra pantalla guardó antes, esta versión ya no vale.
  if (error?.code === "23505") throw changedMeanwhile();
  if (error || !data) throw unavailable();
  return data.id;
}

/** Pasa la propuesta pendiente al plano: crea una versión nueva y la deja registrada. */
export async function acceptPending(db: Db, member: Member, plan: PlanSnapshot): Promise<string> {
  const pending = plan.proposals.find((row) => row.id === plan.pendingId);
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
  return revisionId;
}

/** Deshace lo último: descarta la propuesta, o vuelve a la versión anterior creando otra. */
export async function undo(db: Db, member: Member, plan: PlanSnapshot): Promise<void> {
  if (plan.pendingId !== null) {
    const { data, error } = await db
      .from("proposal")
      .update({ status: "rejected", decided_by: member.userId })
      .eq("id", plan.pendingId)
      .eq("status", "pending")
      .select("id");
    if (error) throw unavailable();
    if (!updatedExactlyOne(data)) throw changedMeanwhile();
    return;
  }
  const target = undoTarget(plan.revisions);
  if (target === null || !plan.current) {
    throw new PlanError(409, "NOTHING_TO_UNDO", "No hay nada más que deshacer.");
  }
  const { data, error } = await db.from("revision").select("doc").eq("id", target).maybeSingle();
  if (error || !data) throw unavailable();
  await insertRevision(db, member, plan.id, {
    seq: plan.current.seq + 1,
    parentId: plan.current.id,
    doc: docOrEmpty(data.doc),
    ops: [],
    basedOn: target,
  });
}

/** Crea el plano en blanco con su primera versión. */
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
  await insertRevision(db, member, data.id, {
    seq: 1,
    parentId: null,
    doc: emptyDoc(),
    ops: [],
  });
  return data.id;
}

export interface NewMessage {
  said: string;
  /** Foto JPEG ya validada. */
  photo: Uint8Array | null;
}

/**
 * Guarda lo que dijo el arquitecto y deja a la IA leyéndolo. Seguir corrigiendo da por buena la
 * propuesta que estaba en pantalla: lo nuevo se construye encima de ella.
 */
export async function sendMessage(
  db: Db,
  member: Member,
  planId: string,
  message: NewMessage,
): Promise<void> {
  if (isWorking(jobOf(planId))) {
    throw new PlanError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");
  }
  const plan = await requirePlan(db, planId);
  const revisionId = plan.current
    ? await acceptPending(db, member, plan)
    : await insertRevision(db, member, planId, {
        seq: 1,
        parentId: null,
        doc: emptyDoc(),
        ops: [],
      });

  let photoPath: string | null = null;
  if (message.photo) {
    photoPath = `${member.orgId}/${planId}/croquis-${randomUUID()}.jpg`;
    const { error } = await db.storage
      .from("sources")
      .upload(photoPath, message.photo, { contentType: "image/jpeg", upsert: false });
    if (error)
      throw new PlanError(503, "PHOTO_FAILED", "No pude guardar la foto. Intente de nuevo.");
  }
  const { data: intent, error } = await db
    .from("intent")
    .insert({
      org_id: member.orgId,
      project_id: planId,
      revision_id: revisionId,
      surface: "plan",
      transcript: message.said,
      snapshot_path: photoPath,
      created_by: member.userId,
    })
    .select(INTENT_COLUMNS)
    .single();
  if (error || !intent) throw unavailable();
  await launch(db, member, { ...plan, base: plan.doc }, intent, message.photo);
}

/** Vuelve a leer el último mensaje, si quedó sin respuesta. */
export async function retryLast(db: Db, member: Member, planId: string): Promise<void> {
  if (isWorking(jobOf(planId))) return;
  const plan = await requirePlan(db, planId);
  const last = plan.intents.at(-1);
  if (!last || plan.proposals.some((row) => row.intent_id === last.id)) {
    throw new PlanError(409, "NOTHING_TO_RETRY", "Ese mensaje ya tiene respuesta.");
  }
  await launch(db, member, plan, last, null);
}

async function requirePlan(db: Db, planId: string): Promise<PlanSnapshot> {
  const plan = await loadPlan(db, planId);
  if (!plan) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
  return plan;
}

async function launch(
  db: Db,
  member: Member,
  plan: PlanSnapshot,
  intent: IntentRow,
  photo: Uint8Array | null,
): Promise<void> {
  const config = sketchAi({ orgId: member.orgId, projectId: plan.id });
  if (!config) {
    throw new PlanError(503, "AI_NOT_CONFIGURED", "Falta conectar la IA en el computador.");
  }
  const background = await detachedClient(db);
  const photoPath = [...plan.intents, intent].findLast((row) => row.snapshot_path)?.snapshot_path;
  const base = plan.base;

  startJob(plan.id, intent.id, async (onStep) => {
    const started = Date.now();
    const bytes = photo ?? (photoPath ? await downloadPhoto(background, photoPath) : null);
    const result = await readSketch(
      {
        doc: base,
        said: intent.transcript ?? "",
        ...(bytes
          ? {
              image: {
                mediaType: "image/jpeg" as const,
                base64: Buffer.from(bytes).toString("base64"),
              },
            }
          : {}),
        lessons: await learnedNotes(background),
        history: historyOf(plan, intent.id),
      },
      { ai: config.ai, model: config.model, effort: config.effort, onStep },
    );
    const { error } = await background.from("proposal").insert({
      org_id: member.orgId,
      project_id: plan.id,
      revision_id: intent.revision_id,
      intent_id: intent.id,
      source: SKETCH_SOURCE,
      ops: (changesPlan(base, result) ? result.ops : []) as unknown as Json,
      question: (result.questions[0] ?? null) as unknown as Json,
      reading: result.understood,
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
  });
}

/**
 * Cliente para seguir trabajando después de responder: usa la sesión de quien pidió la lectura, no
 * una clave de servicio, así que las reglas de la base se siguen aplicando.
 */
async function detachedClient(db: Db): Promise<Db> {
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

export async function learnedNotes(db: Db): Promise<string[]> {
  return (await listLearned(db)).map((note) => note.text);
}

export async function listLearned(db: Db): Promise<LearnedNote[]> {
  const { data, error } = await db
    .from("learned_note")
    .select("id, text")
    .order("created_at", { ascending: true });
  if (error) throw unavailable();
  return data ?? [];
}

function historyOf(plan: PlanSnapshot, currentIntentId: string): Exchange[] {
  return plan.messages
    .filter((message) => message.id !== currentIntentId)
    .slice(-HISTORY_TURNS)
    .map((message) => ({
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
