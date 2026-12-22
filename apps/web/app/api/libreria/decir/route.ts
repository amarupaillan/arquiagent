import { z } from "zod";

import { jsonError } from "../../../../lib/http";
import { outside } from "../../../../lib/library/outside";
import { tellFinder } from "../../../../lib/library/tell";
import { withDrawer } from "../../../../lib/plans/api";
import { once } from "../../../../lib/plans/once";

const Body = z.strictObject({
  said: z.string().trim().min(1).max(600),
  where: z.enum(["suppliers", "internet"]).optional(),
});

/** Lo que la persona le dice al buscador, hablado o escrito: sus empresas, qué buscar, o las dos. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Dígalo más corto.");
      return Response.json(
        await tellFinder(db, member, body.data.said, outside(member), body.data.where),
      );
    }),
  );
}
