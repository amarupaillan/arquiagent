import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { acceptPending, loadPlan, undo } from "../../../../../lib/plans/store";

const Body = z.object({ decision: z.enum(["aceptar", "deshacer"]) });

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonError(400, "INVALID", "No entendí esa acción.");
    if (isWorking(jobOf(id))) {
      return jsonError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");
    }
    const plan = await loadPlan(db, id);
    if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
    if (body.data.decision === "aceptar") await acceptPending(db, member, plan);
    else await undo(db, member, plan);
    return Response.json({ ok: true });
  });
}
