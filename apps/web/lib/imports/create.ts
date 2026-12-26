import "server-only";

import { randomUUID } from "node:crypto";

import type { Op } from "@arquiagent/ops-schema";
import { readPlan } from "@arquiagent/plan-contract";
import { apply, emptyDoc } from "@arquiagent/plan-core";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { PlanError } from "../plans/errors";
import type { PlanSnapshot } from "../plans/store";
import {
  changedMeanwhile,
  changing,
  type Db,
  insertIntent,
  insertRevision,
  savePhoto,
  SKETCH_SOURCE,
  unavailable,
} from "../plans/store";
import { apartFrom, openQuestions } from "./answers";
import { type Changes, corrected, doubtOps, scaleSettled, toReview } from "./changes";
import type { Reading } from "./contract";
import type { CadKind } from "./file-kind";
import type { ImportForm } from "./form";
import { detailsOf, saidOf, understoodOf } from "./tell";

/** Los tres primeros los acepta el bucket `sources` (20261211120000); los demás, la 20261223120000. */
const MIME: Record<CadKind, string> = {
  pdf: "application/pdf",
  dxf: "image/vnd.dxf",
  dwg: "image/vnd.dwg",
  dwfx: "model/vnd.dwfx+xps",
  svg: "image/svg+xml",
};
const NEW_TYPES: readonly CadKind[] = ["dwfx", "svg"];

export interface Proposed {
  ops: Op[];
  pieces: Reading["pieces"];
  doubts: Reading["pieces"];
}

/**
 * Lo que se va a proponer: lo leído con las correcciones de la persona. Lanza un aviso si no se puede
 * crear un plano con eso. Se comprueba antes de guardar nada.
 */
export function proposedFrom(reading: Reading, changes: Changes): Proposed {
  if (reading.status !== "ready" || !reading.scale) {
    throw reading.status === "needs_scale"
      ? new PlanError(422, "NEEDS_SCALE", "Falta la escala. Indique una medida que conozca.")
      : new PlanError(422, "NO_DRAWING", "En esa página no encontré un dibujo que pueda medir.");
  }
  if (!scaleSettled(reading.scale, changes)) {
    throw new PlanError(422, "NEEDS_SCALE", "Falta confirmar la escala antes de crear el plano.");
  }
  const { ops, pieces } = corrected(reading, changes);
  if (pieces.length === 0 || ops.length === 0) {
    throw new PlanError(422, "NOTHING_LEFT", "No queda nada que poner en el plano.");
  }
  const doubts = toReview(pieces, changes);
  const all = [...ops, ...doubtOps(ops, doubts)];
  const applied = apply(emptyDoc(), all);
  if (!applied.ok || !readPlan(applied.value).ok) {
    const code = applied.ok ? "UNREADABLE" : applied.error.code;
    console.error(JSON.stringify({ event: "plan_import_not_applied", code }));
    throw new PlanError(
      422,
      "CANNOT",
      "Leí el dibujo, pero algo no calza y no pude armar el plano. Pruebe leyendo solo una parte.",
    );
  }
  return { ops: all, pieces, doubts };
}

/**
 * Deja lo leído como propuesta pendiente (en azul) sobre una hoja en blanco: nada es parte del plano
 * hasta que la persona lo acepte. Si un intento anterior quedó a medias, sigue desde ahí.
 */
export function proposeImport(
  db: Db,
  member: Member,
  planId: string,
  { form, reading, proposed }: { form: ImportForm; reading: Reading; proposed: Proposed },
): Promise<void> {
  return changing(db, member, planId, async (plan) => {
    const said = saidOf(form.fileName, reading, form.request.area !== null);
    if (!isBlank(plan, said)) throw changedMeanwhile();
    const path = await saveSource(db, member, planId, form);
    const revisionId =
      plan.current?.id ??
      (await insertRevision(db, member, planId, {
        seq: 1,
        parentId: null,
        doc: emptyDoc(),
        ops: [],
      }));
    // La base solo acepta la respuesta de quien mandó el mensaje.
    const before = plan.intents.findLast((intent) => intent.created_by === member.userId);
    const intentId =
      before?.id ??
      (
        await insertIntent(db, member, planId, {
          revisionId,
          said,
          photoPath: form.photo ? await savePhoto(db, member, planId, form.photo) : null,
        })
      ).id;
    const { error } = await db.from("proposal").insert({
      org_id: member.orgId,
      project_id: planId,
      revision_id: revisionId,
      intent_id: intentId,
      // El único origen que la base deja guardar a una persona (`proposal_insert_sketch`).
      source: SKETCH_SOURCE,
      ops: proposed.ops as unknown as Json,
      question: null,
      reading: understoodOf(reading, proposed.pieces),
      details: {
        ...detailsOf(
          reading,
          proposed.doubts,
          apartFrom(openQuestions(reading, form.changes), proposed.doubts),
        ),
        // De dónde salió: con el archivo y el pedido se puede volver a leer igual.
        import: { path, kind: form.kind, request: form.request, scale: reading.scale },
      } as unknown as Json,
      model: "lector-cad",
      latency_ms: 0,
    });
    if (error) {
      console.error(JSON.stringify({ event: "proposal_insert_failed", code: error.code }));
      throw unavailable();
    }
  });
}

/** Nuevo, o el mismo pedido que quedó sin su propuesta. */
const isBlank = (plan: PlanSnapshot, said: string): boolean =>
  plan.proposals.length === 0 &&
  (plan.current === null || plan.current.seq === 1) &&
  plan.intents.every((intent) => intent.transcript === said);

async function saveSource(
  db: Db,
  member: Member,
  planId: string,
  { bytes, kind }: Pick<ImportForm, "bytes" | "kind">,
): Promise<string | null> {
  const path = `${member.orgId}/${planId}/original-${randomUUID()}.${kind}`;
  const { error } = await db.storage
    .from("sources")
    .upload(path, bytes, { contentType: MIME[kind], upsert: false });
  if (error && NEW_TYPES.includes(kind) && /mime type/i.test(error.message)) {
    // Sin esa migración, el plano se crea igual y lo que falta es la copia del original.
    console.error(JSON.stringify({ event: "plan_import_source_not_kept", kind }));
    return null;
  }
  if (error) {
    throw new PlanError(503, "FILE_FAILED", "No pude guardar el archivo. Intente de nuevo.");
  }
  return path;
}
