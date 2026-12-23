import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import { LIMITS } from "../../../../../../lib/library/portal/limits";
import { deskOf, startRun, stopRun } from "../../../../../../lib/library/portal/service";
import { withDrawer } from "../../../../../../lib/plans/api";
import { once } from "../../../../../../lib/plans/once";

interface Context {
  params: Promise<{ sitio: string }>;
}
const Body = z.strictObject({
  limit: z.literal(LIMITS),
  useAccount: z.boolean(),
  fresh: z.boolean().default(false),
  catalog: z.string().max(2000).nullable().default(null),
  allowed: z.boolean(),
  permission: z.string().max(500).nullish(),
  retry: z.boolean().default(false),
});

/** Cómo va. La pantalla lo pregunta mientras trabaja. */
export async function GET(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) =>
    Response.json({ desk: await deskOf(db, member, (await context.params).sitio) }),
  );
}

/** Parte a traer equipos, o sigue donde quedó. */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Elija cuántos equipos traer.");
      const { sitio } = await context.params;
      return Response.json({ desk: await startRun(db, member, sitio, body.data) });
    }),
  );
}

/** Lo detiene. Lo que alcanzó a traer queda. */
export async function DELETE(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) =>
    Response.json({ desk: await stopRun(db, member, (await context.params).sitio) }),
  );
}
