import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import { outside } from "../../../../../../lib/library/outside";
import { readOption } from "../../../../../../lib/library/store";
import { withDrawer } from "../../../../../../lib/plans/api";
import { once } from "../../../../../../lib/plans/once";

const Body = z.strictObject({ option: z.number().int().min(0).max(50) });

/** La persona permite abrir el sitio de una opción: queda permitido y se lee su página. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = z.uuid().safeParse((await context.params).id);
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!id.success || !body.success) return jsonError(400, "INVALID", "No entendí esa opción.");
      const candidate = await readOption(db, member, id.data, body.data.option, outside(member));
      return Response.json({ candidate });
    }),
  );
}
