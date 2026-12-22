import { readPlan } from "@arquiagent/plan-contract";

import { corrections } from "../../../../../lib/corrections/store";
import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { proposeCommand } from "../../../../../lib/plans/commands";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { stillCurrent } from "../../../../../lib/plans/state";
import { learnedNotes, loadPlan } from "../../../../../lib/plans/store";
import { commandAi } from "../../../../../lib/understand/ai";
import { OrderBody, takeOrder } from "../../../../../lib/understand/order";
import { planApplier, planResolver } from "../../../../../lib/understand/resolver";

/**
 * Entiende una corrección corta sobre lo que está en pantalla. Si queda claro qué hacer, la deja aquí
 * mismo como propuesta: de la pantalla nunca vuelven operaciones. El plano guardado no cambia.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const body = OrderBody.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonError(400, "INVALID", "No entendí ese pedido.");
    if (!planResolver) {
      return jsonError(503, "ORDERS_NOT_READY", "Las órdenes cortas todavía no están conectadas.");
    }
    if (isWorking(jobOf(id))) {
      return jsonError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");
    }
    const plan = await loadPlan(db, id);
    if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
    if (!stillCurrent(body.data.seen, plan)) {
      return jsonError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");
    }
    const read = readPlan(plan.doc);
    if (!read.ok) {
      return jsonError(409, "UNREADABLE", "No pude abrir este plano. Avise antes de seguir.");
    }

    const questions = plan.messages.at(-1)?.reply?.details.questions.length ?? 0;
    const result = await takeOrder(
      body.data,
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
        lessons: () => learnedNotes(db),
      },
    );
    if (!result.ok) {
      return jsonError(409, "UNKNOWN_PIECE", "Esa pieza ya no está en el plano. Tóquela de nuevo.");
    }
    const { answer, correction_id } = result;
    if (answer.kind !== "ops") return Response.json({ ...answer, correction_id });
    const proposed = await proposeCommand(db, member, id, {
      commands: answer.commands,
      view: body.data.view,
      said: body.data.said,
      seen: body.data.seen,
      selected: body.data.selected,
      source: "phrase",
      ...(correction_id ? { correctionId: correction_id } : {}),
    });
    return Response.json({ ...proposed, correction_id });
  });
}
