import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import { saveBrought } from "../../../../../../lib/library/portal/service";
import { DimsInput } from "../../../../../../lib/library/store";
import { withDrawer } from "../../../../../../lib/plans/api";
import { once } from "../../../../../../lib/plans/once";

const Body = z.strictObject({ url: z.string().min(1).max(2048), dims: DimsInput.optional() });

/** Guarda en la librería un equipo de los que se trajeron. De a uno: así se ve cuál falló. */
export async function POST(
  request: Request,
  context: { params: Promise<{ sitio: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Elija un equipo.");
      return Response.json(await saveBrought(db, member, (await context.params).sitio, body.data));
    }),
  );
}
