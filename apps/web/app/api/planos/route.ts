import { jsonError } from "../../../lib/http";
import { withDrawer } from "../../../lib/plans/api";
import { defaultPlanName, readMessageForm } from "../../../lib/plans/message-form";
import { createPlan, sendMessage } from "../../../lib/plans/store";

/** Plano nuevo: crea el plano y deja a la IA leyendo el primer croquis. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const form = await readMessageForm(await request.formData());
    if (!form.ok) return jsonError(400, "INVALID", form.message);
    const { said, photo, name } = form.value;
    const id = await createPlan(db, member, name || defaultPlanName(new Date()));
    await sendMessage(db, member, id, { said, photo });
    return Response.json({ id }, { status: 201 });
  });
}
