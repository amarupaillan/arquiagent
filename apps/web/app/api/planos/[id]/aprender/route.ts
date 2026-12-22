import { Correction } from "@arquiagent/plan-contract";
import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { learnWrong } from "../../../../../lib/plans/learning";
import { loadPlan } from "../../../../../lib/plans/store";

const Body = z.strictObject({
  proposal: z.uuid(),
  /** Sin dato: era otra cosa. */
  wrong: Correction.shape.wrong,
});

/** Qué estaba mal en una propuesta que acaba de sacar ("No era eso"). No cambia el plano. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonError(400, "INVALID", "No entendí qué estaba mal.");
    const plan = await loadPlan(db, id, member.orgId);
    if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
    await learnWrong(member.orgId, plan, body.data.proposal, body.data.wrong);
    return Response.json({ ok: true });
  });
}
