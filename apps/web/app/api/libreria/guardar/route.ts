import { z } from "zod";

import { jsonError } from "../../../../lib/http";
import { DimsInput, saveOption } from "../../../../lib/library/store";
import { withDrawer } from "../../../../lib/plans/api";
import { once } from "../../../../lib/plans/once";

const Body = z.strictObject({
  search: z.uuid(),
  option: z.number().int().min(0).max(50),
  name: z.string().trim().min(1).max(120).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  dims: DimsInput.optional(),
});

/** Guarda en la librería la opción que la persona eligió, con su foto y su archivo 3D. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Revise el nombre y las medidas.");
      return Response.json(await saveOption(db, member, body.data));
    }),
  );
}
