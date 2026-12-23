import { jsonError, readCapped } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { loadPlan, versionDocs } from "../../../../../lib/plans/store";
import { fetchModels, renderDesk, renderOffer } from "../../../../../lib/renders/desk";
import { RenderRefused } from "../../../../../lib/renders/jobs";
import { RenderOrder } from "../../../../../lib/renders/types";

type Context = { params: Promise<{ id: string }> };

const MAX_BYTES = 600_000;
const missing = (): Response => jsonError(404, "NOT_FOUND", "Ese plano no existe.");

/** Manda un render realista. Contesta al tiro: la foto llega después a la pantalla Renders. */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const planId = planIdOrThrow((await context.params).id);
      const plan = await loadPlan(db, planId, member.orgId);
      if (!plan) return missing();
      const desk = renderDesk();
      if (!desk) {
        return jsonError(503, "NO_ENGINE", "Falta conectar el render realista. Avísele a Amaru.");
      }
      const body = await readCapped(request.body, MAX_BYTES);
      const order = RenderOrder.safeParse(body && parsed(body));
      if (!order.success) {
        return jsonError(400, "INVALID", "Ese pedido no llegó bien. Vuelva a intentarlo.");
      }
      // Solo dice qué versión: el plano sale de la base.
      const { revision } = order.data;
      const version = plan.revisions.find((row) => row.id === revision)?.seq;
      const doc = (await versionDocs(db, planId, 0)).find((row) => row.id === revision)?.doc;
      if (version === undefined || !doc) {
        return jsonError(409, "STALE", "Ya no encuentro esa versión del plano.");
      }
      try {
        const { job, again } = await desk.order(
          { orgId: member.orgId, planId },
          {
            order: order.data,
            plan: doc,
            version,
            models: (folder) =>
              fetchModels(db, member, doc, folder, order.data.plain_models === true),
          },
        );
        return Response.json({ job, again }, { status: again ? 200 : 202 });
      } catch (error) {
        if (!(error instanceof RenderRefused)) throw error;
        return jsonError(409, error.code, error.message);
      }
    }),
  );
}

/** Los renders de un plano, y lo que se necesita saber para pedir otro. */
export async function GET(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const planId = planIdOrThrow((await context.params).id);
    if (!(await loadPlan(db, planId, member.orgId))) return missing();
    const [jobs, offer] = await Promise.all([
      renderDesk()?.list({ orgId: member.orgId, planId }) ?? [],
      renderOffer(),
    ]);
    return Response.json({ jobs, offer });
  });
}

function parsed(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
}
