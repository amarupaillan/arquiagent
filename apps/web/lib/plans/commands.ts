import "server-only";

import type { Command, CommandOption, PlanDoc, View } from "@arquiagent/plan-contract";
import { canonicalJson, type Doc, resolveCommand } from "@arquiagent/plan-core";
import { z } from "zod";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { halfOriginal, lockedPiece, lockedText, newlyDressed } from "../library/locked";
import { listProducts } from "../library/store";
import { PlanError } from "./errors";
import { coalesce, continues, type Resolver, runCommands } from "./run-command";
import { type Order, readDetails, stillCurrent, viewOf } from "./state";
import {
  acceptPending,
  changedMeanwhile,
  changing,
  type Db,
  discard,
  insertIntent,
  pendingOf,
  type PlanSnapshot,
  SKETCH_SOURCE,
  supersede,
  unavailable,
} from "./store";

export interface NewCommand {
  /** Normalmente una. Una frase puede traer varias: van todas o ninguna. */
  commands: readonly Command[];
  view: View;
  /** Lo que dijo, o lo que hizo con los botones. Es lo que queda en la conversación. */
  said: string;
  /** Lo que la persona tenía en pantalla (ver `viewOf`). */
  seen: string;
  /** Ids de lo que tenía elegido. */
  selected: readonly string[];
  source: Order["source"];
  /** Anotación de la frase de la que salió, para cerrarla cuando la persona decida. */
  correctionId?: string;
}

export type Proposed =
  /** `seen`: lo que queda en pantalla, para encadenar el cambio siguiente sin esperar la página. */
  | { kind: "proposed"; said: string; seen: string }
  | { kind: "question"; text: string; options: CommandOption[] };

/**
 * Deja una orden como propuesta pendiente, sin llamar a la IA. Las operaciones se calculan aquí: de
 * la pantalla llega solo la orden. Una pregunta o un error no guardan ni aceptan nada.
 *
 * Una corrección distinta da por buena la propuesta anterior (D53). Los toques seguidos sobre la misma
 * pieza no: se suman a la propuesta pendiente, y diez toques de 1 cm son un solo cambio de 10 cm.
 */
export function proposeCommand(
  db: Db,
  member: Member,
  planId: string,
  input: NewCommand,
  resolve: Resolver = resolveCommand,
): Promise<Proposed> {
  return changing(db, member, planId, async (plan) => {
    if (!stillCurrent(input.seen, plan)) throw changedMeanwhile();
    if (!plan.current) throw new PlanError(409, "EMPTY", "Todavía no hay un plano.");
    const started = Date.now();
    const earlier = adjusting(plan, input);
    const commands = earlier ? coalesce([...earlier, ...input.commands]) : [...input.commands];
    const ran = runCommands(earlier ? plan.base : plan.doc, commands, input.view, resolve);
    if (ran.kind === "question") return ran;
    if (ran.kind === "error") throw new PlanError(422, "CANNOT", ran.message);

    const pending = pendingOf(plan);
    // Volvió justo a donde estaba: no queda nada que decidir.
    if (earlier && pending && ran.ops.length === 0) {
      await discard(db, member, pending.id);
      return { kind: "proposed", said: "Quedó como estaba.", seen: viewOf(plan.current.id, null) };
    }
    if (ran.ops.length === 0) {
      throw new PlanError(422, "CANNOT", ran.said || "Eso ya está así.");
    }

    await refuseBrand(db, member, earlier ? plan.base : plan.doc, ran.doc);
    const revisionId = earlier
      ? plan.current.id
      : await acceptPending(db, member, plan, { passing: stillShaping(plan, input) });
    const intentId =
      (earlier && ownIntentOf(plan, pending?.intent_id ?? null, member)) ??
      (
        await insertIntent(db, member, planId, {
          revisionId,
          said: input.said,
          photoPath: null,
          selected: [...input.selected],
        })
      ).id;
    const correctionId =
      input.correctionId ??
      (earlier && pending ? readDetails(pending.details).correction_id : undefined);
    const order: Order = { commands, view: input.view, source: input.source };
    const { data, error } = await db
      .from("proposal")
      .insert({
        org_id: member.orgId,
        project_id: planId,
        revision_id: revisionId,
        intent_id: intentId,
        source: SKETCH_SOURCE,
        ops: ran.ops as unknown as Json,
        reading: ran.said,
        details: {
          order,
          ...(correctionId ? { correction_id: correctionId } : {}),
        } as unknown as Json,
        model: "reglas",
        latency_ms: Date.now() - started,
      })
      .select("id")
      .single();
    if (error || !data) throw unavailable();
    if (earlier && pending) await supersede(db, member, pending.id);
    return { kind: "proposed", said: ran.said, seen: viewOf(revisionId, data.id) };
  });
}

/** Un original no cambia de material ni queda a medias, lo pida quien lo pida. */
async function refuseBrand(db: Db, member: Member, before: Doc, after: Doc): Promise<void> {
  const dressed = newlyDressed(before as unknown as PlanDoc, after as unknown as PlanDoc);
  // Las que dejan de ser un producto, o pasan a ser otro.
  const swapped = [...new Set([...Object.keys(before.equipment), ...Object.keys(after.equipment)])]
    .map((id) => [before.equipment[id]?.catalog_id, after.equipment[id]] as const)
    .filter(([was, now]) => now !== undefined && was !== now.catalog_id)
    .flatMap(([was, now]) => [was ?? [], now?.catalog_id ?? []].flat());
  const worn = dressed.flatMap(({ catalog_id }) => catalog_id ?? []);
  const ids = [...new Set([...worn, ...swapped])].filter((id) => z.uuid().safeParse(id).success);
  const products = ids.length === 0 ? [] : await listProducts(db, member, { ids });
  const locked = dressed.map((piece) => lockedPiece(piece, products)).find((found) => found);
  if (locked) throw new PlanError(422, "CANNOT", lockedText(locked));
  const half = halfOriginal(before as unknown as PlanDoc, after as unknown as PlanDoc, products);
  if (half !== null) throw new PlanError(422, "CANNOT", half);
}

/** Órdenes de la propuesta pendiente, si esta es otro toque del mismo ajuste. */
function adjusting(plan: PlanSnapshot, input: NewCommand): Command[] | null {
  const pending = pendingOf(plan);
  const order = pending ? readDetails(pending.details).order : undefined;
  if (input.source !== "button" || order?.source !== "button") return null;
  if (canonicalJson(order.view) !== canonicalJson(input.view)) return null;
  return input.commands.every((command) => continues(order.commands, command))
    ? order.commands
    : null;
}

/** Otro gesto del diseñador sobre la misma pieza: la forma anterior no es con la que se queda. */
function stillShaping(plan: PlanSnapshot, input: NewCommand): boolean {
  const pending = pendingOf(plan);
  const order = pending ? readDetails(pending.details).order : undefined;
  if (input.source !== "hand" || order?.source !== "hand") return false;
  const pieces = (commands: readonly Command[]): string =>
    canonicalJson(
      commands.flatMap((c) =>
        c.verb === "raw" ? c.ops.map((op) => ("id" in op ? op.id : null)) : "id" in c ? c.id : null,
      ),
    );
  return pieces(order.commands) === pieces(input.commands);
}

/** La base solo acepta respuestas a un mensaje propio: si lo empezó otra persona, va uno nuevo. */
const ownIntentOf = (plan: PlanSnapshot, intentId: string | null, member: Member): string | null =>
  plan.intents.find((intent) => intent.id === intentId && intent.created_by === member.userId)
    ?.id ?? null;
