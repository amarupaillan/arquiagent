import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { restoreVersion } from "../../../../../lib/plans/store";

const Body = z.object({ version: z.uuid(), seen: z.string().max(100) });

/** Vuelve a una versión de la historia: guarda una nueva igual a ella. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success)
        return jsonError(400, "INVALID", "No entendí a qué versión quiere volver.");
      await restoreVersion(db, member, id, body.data.version, body.data.seen);
      return Response.json({ ok: true });
    }),
  );
}
