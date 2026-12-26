import { folderOf } from "../../../lib/folders/http";
import { movePlan } from "../../../lib/folders/store";
import { jsonError } from "../../../lib/http";
import { explain, withDrawer } from "../../../lib/plans/api";
import { defaultPlanName, readMessageForm } from "../../../lib/plans/message-form";
import { once } from "../../../lib/plans/once";
import { createPlan, sendMessage } from "../../../lib/plans/store";

/** Plano nuevo: crea el plano y deja a la IA leyendo el primer croquis. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const data = await request.formData();
      const folder = folderOf(data);
      const form = await readMessageForm(data);
      if (!form.ok) return jsonError(400, "INVALID", form.message);
      const { said, photo, name, plan } = form.value;
      const id = plan ?? (await createPlan(db, member, name || defaultPlanName(new Date())));
      try {
        if (folder) await movePlan(db, member, id, folder);
        await sendMessage(db, member, id, { said, photo, seen: null });
      } catch (error) {
        // El plano ya existe: con su id, el próximo intento sigue en ese y no deja otro vacío.
        const { status, code, message } = explain(error);
        return Response.json({ id, error: { code, message } }, { status });
      }
      return Response.json({ id }, { status: 201 });
    }),
  );
}
