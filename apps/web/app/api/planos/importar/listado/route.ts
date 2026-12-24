import { listAi, listKind, readList } from "../../../../../lib/imports/code-list";
import { formOf } from "../../../../../lib/imports/form";
import { withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { PlanError } from "../../../../../lib/plans/errors";

/** Lee el listado que dice qué es cada código (PDF, Excel, CSV o foto). No guarda nada. */
export function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ member }) => {
      const file = (await formOf(request)).get("file");
      if (!(file instanceof File)) throw new PlanError(400, "INVALID", "Elija el listado.");
      const kind = await listKind(file);
      const bytes = new Uint8Array(await file.arrayBuffer());
      return Response.json(
        await readList(bytes, kind, kind === "photo" ? listAi(member.orgId) : null, request.signal),
      );
    }),
  );
}
