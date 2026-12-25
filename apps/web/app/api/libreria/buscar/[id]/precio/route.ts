import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import { outside } from "../../../../../../lib/library/outside";
import { quoteSearch } from "../../../../../../lib/library/store";
import { withDrawer } from "../../../../../../lib/plans/api";
import { once } from "../../../../../../lib/plans/once";

/** Cuánto vale, más o menos, lo que se buscó. Con una foto ya viene en la búsqueda. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = z.uuid().safeParse((await context.params).id);
      if (!id.success) return jsonError(400, "INVALID", "No entendí esa búsqueda.");
      return Response.json({ quote: await quoteSearch(db, member, id.data, outside(member)) });
    }),
  );
}
