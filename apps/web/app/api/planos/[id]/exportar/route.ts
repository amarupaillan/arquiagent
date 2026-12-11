import { planIdOrThrow, seeOther, withDrawer } from "../../../../../lib/plans/api";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { noticePage } from "../../../../../lib/plans/notice";
import { acceptPending, loadPlan, PlanError } from "../../../../../lib/plans/store";
import { SHEET_TYPES } from "../../../../../lib/plans/sheet-file";

/**
 * Botones PDF y DXF. Exportar da por buena la propuesta que está en pantalla: lo que sale en el
 * archivo es siempre una versión guardada, y se puede volver a pedir.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const format = (await request.formData()).get("formato");
    if (typeof format !== "string" || !Object.hasOwn(SHEET_TYPES, format)) {
      throw new PlanError(400, "INVALID", "No entendí qué archivo quiere.");
    }
    if (isWorking(jobOf(id))) {
      throw new PlanError(409, "BUSY", "Todavía estoy con lo último que me pidió. Espere un poco.");
    }
    const plan = await loadPlan(db, id);
    if (!plan) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
    const version = await acceptPending(db, member, plan);
    return seeOther(`/api/planos/${id}/archivo?version=${version}&formato=${format}`);
  }, noticePage);
}
