import { jsonError } from "../../../../../lib/http";
import { readPhotoForm } from "../../../../../lib/photos/form";
import { PhotosFull, photoStore } from "../../../../../lib/photos/store";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { loadPlan, versionDocs } from "../../../../../lib/plans/store";

type Context = { params: Promise<{ id: string }> };

const missing = (): Response => jsonError(404, "NOT_FOUND", "Ese plano no existe.");

/** Guarda una foto del render con el plano y la maqueta de los que salió. */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const planId = planIdOrThrow((await context.params).id);
      const store = photoStore();
      if (!store) {
        return jsonError(503, "NO_FOLDER", "Este servidor no tiene dónde guardarla. Descárguela.");
      }
      const plan = await loadPlan(db, planId, member.orgId);
      if (!plan) return missing();
      const form = await readPhotoForm(await request.formData());
      if (!form.ok) return jsonError(form.status, "INVALID", form.message);
      // El plano no lo manda la pantalla: se guarda el de esa versión, tal como está en la base.
      const { revision } = form.facts;
      const version = plan.revisions.find((row) => row.id === revision)?.seq;
      const doc = (await versionDocs(db, planId, 0)).find((row) => row.id === revision)?.doc;
      if (version === undefined || !doc) {
        return jsonError(409, "STALE", "Ya no encuentro la versión del plano de esa foto.");
      }
      try {
        const photo = await store.save(
          { orgId: member.orgId, planId },
          { image: form.image, plan: doc, scene: form.scene, facts: { ...form.facts, version } },
        );
        return Response.json({ photo }, { status: 201 });
      } catch (error) {
        if (!(error instanceof PhotosFull)) throw error;
        return jsonError(409, "FULL", "Este plano ya tiene 200 fotos guardadas. Descárguela.");
      }
    }),
  );
}

/** Las fotos de un plano, la más nueva primero. */
export async function GET(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const planId = planIdOrThrow((await context.params).id);
    if (!(await loadPlan(db, planId, member.orgId))) return missing();
    const photos = (await photoStore()?.list({ orgId: member.orgId, planId })) ?? [];
    return Response.json({ photos });
  });
}
