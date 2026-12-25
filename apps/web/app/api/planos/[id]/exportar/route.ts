import { planIdOrThrow, seeOther, withDrawer } from "../../../../../lib/plans/api";
import { noticePage } from "../../../../../lib/plans/notice";
import { SHEET_TYPES } from "../../../../../lib/plans/sheet-file";
import { PlanError, versionToExport } from "../../../../../lib/plans/store";

/** Botones PDF y DXF. `cambio`: con la propuesta sin responder, o sin ella. Responde una página, no JSON: el archivo se abre en su propia pestaña. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const form = await request.formData();
    const format = form.get("formato");
    const seen = form.get("seen");
    if (typeof format !== "string" || !Object.hasOwn(SHEET_TYPES, format)) {
      throw new PlanError(400, "INVALID", "No entendí qué archivo quiere.");
    }
    if (typeof seen !== "string") {
      throw new PlanError(400, "INVALID", "Vuelva a abrir el plano y exporte de nuevo.");
    }
    const change = form.get("cambio");
    if (change !== null && change !== "con" && change !== "sin") {
      throw new PlanError(400, "INVALID", "No entendí si el archivo va con el cambio o sin él.");
    }
    const version = await versionToExport(db, member, id, seen, change);
    return seeOther(`/api/planos/${id}/archivo?version=${version}&formato=${format}`);
  }, noticePage);
}
