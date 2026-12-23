import { withDrawer } from "../../../../lib/plans/api";
import { listPortals } from "../../../../lib/portal/accounts";
import { runOf } from "../../../../lib/portal/runs";

/** Portales que la app conoce, qué le falta a cada uno y si hay una visita andando. */
export async function GET(): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const portals = await listPortals(db, member);
    return Response.json({
      portals: portals.map((portal) => ({ ...portal, run: runOf(member, portal.site) })),
    });
  });
}
