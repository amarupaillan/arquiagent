import { jsonError, readCapped } from "../../../../../lib/http";
import { namesAi, NamesRequest, proposeNames } from "../../../../../lib/imports/names";
import { withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";

const MAX_BYTES = 256 * 1024;

/** Propone nombres para los equipos dudosos. No cambia nada: la persona los acepta o los corrige. */
export function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ member }) => {
      const bytes = await readCapped(request.body, MAX_BYTES);
      let raw: unknown = null;
      try {
        raw = bytes && JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        // Queda en null y se contesta abajo.
      }
      const asked = NamesRequest.safeParse(raw);
      if (!asked.success) {
        return jsonError(400, "INVALID", "No hay equipos por nombrar.");
      }
      return Response.json({ names: await proposeNames(asked.data, namesAi(member.orgId)) });
    }),
  );
}
