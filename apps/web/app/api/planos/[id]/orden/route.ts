import { readPlan } from "@arquiagent/plan-contract";

import type { Member } from "../../../../../lib/auth/session";
import { corrections } from "../../../../../lib/corrections/store";
import { DailyLimitError } from "../../../../../lib/costs/shared";
import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { proposeCommand } from "../../../../../lib/plans/commands";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { stillCurrent } from "../../../../../lib/plans/state";
import { type Db, learnedNotes, loadPlan } from "../../../../../lib/plans/store";
import { commandAi } from "../../../../../lib/understand/ai";
import { alone } from "../../../../../lib/understand/alone";
import { OrderBody, takeOrder } from "../../../../../lib/understand/order";
import { planApplier, planResolver } from "../../../../../lib/understand/resolver";

const busy = (): Response =>
  jsonError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");

/**
 * Entiende una corrección corta sobre lo que está en pantalla. Si queda claro qué hacer, la deja aquí
 * mismo como propuesta: de la pantalla nunca vuelven operaciones. El plano guardado no cambia.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = OrderBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No entendí ese pedido.");
      if (isWorking(jobOf(id))) return busy();
      return (await alone(id, () => answer(id, body.data, db, member))) ?? busy();
    }),
  );
}

async function answer(id: string, order: OrderBody, db: Db, member: Member): Promise<Response> {
  const plan = await loadPlan(db, id, member.orgId);
  if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
  if (!stillCurrent(order.seen, plan)) {
    return jsonError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");
  }
  const read = readPlan(plan.doc);
  if (!read.ok) {
    return jsonError(409, "UNREADABLE", "No pude abrir este plano. Avise antes de seguir.");
  }

  const questions = plan.messages.at(-1)?.reply?.details.questions.length ?? 0;
  try {
    const result = await takeOrder(
      order,
      {
        orgId: member.orgId,
        userId: member.userId,
        planId: id,
        revisionId: plan.current?.id ?? null,
        doc: read.plan,
        // Con una pregunta abierta, un "sí" la contesta a ella: no acepta la propuesta.
        awaiting: questions > 0 ? "question" : plan.pendingId !== null ? "proposal" : null,
      },
      {
        resolve: planResolver,
        apply: planApplier,
        ai: commandAi({ orgId: member.orgId, projectId: id }),
        corrections: corrections(),
        lessons: () => learnedNotes(db, member.orgId),
      },
    );
    if (!result.ok) {
      return jsonError(409, "UNKNOWN_PIECE", "Esa pieza ya no está en el plano. Tóquela de nuevo.");
    }
    const understood = result.answer;
    const { correction_id } = result;
    if (understood.kind !== "ops") return Response.json({ ...understood, correction_id });
    const proposed = await proposeCommand(db, member, id, {
      commands: understood.commands,
      view: order.view,
      said: order.said,
      seen: order.seen,
      selected: order.selected,
      source: "phrase",
      ...(correction_id ? { correctionId: correction_id } : {}),
    });
    return Response.json({ ...proposed, correction_id });
  } catch (error) {
    if (error instanceof DailyLimitError) return jsonError(429, "AI_DAILY_LIMIT", error.message);
    throw error;
  }
}
