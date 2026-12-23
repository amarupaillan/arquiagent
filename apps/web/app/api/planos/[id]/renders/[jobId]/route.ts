import { jsonError } from "../../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../../lib/plans/api";
import { loadPlan } from "../../../../../../lib/plans/store";
import { renderDesk } from "../../../../../../lib/renders/desk";

type Context = { params: Promise<{ id: string; jobId: string }> };

/** Cancela un render que todavía no termina. Si ya terminó, dice cómo quedó. */
export async function DELETE(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const { id, jobId } = await context.params;
    const planId = planIdOrThrow(id);
    const plan = await loadPlan(db, planId, member.orgId);
    const job = plan && (await renderDesk()?.cancel({ orgId: member.orgId, planId }, jobId));
    return job ? Response.json({ job }) : jsonError(404, "NOT_FOUND", "Ese render no existe.");
  });
}
