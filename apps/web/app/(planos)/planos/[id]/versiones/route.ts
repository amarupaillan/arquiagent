import { getAccess } from "../../../../../lib/auth/session";
import { jsonError } from "../../../../../lib/http";
import { explain, planIdOrThrow } from "../../../../../lib/plans/api";
import { requireListed, versionDocs } from "../../../../../lib/plans/store";
import { createServerSupabase } from "../../../../../lib/supabase/server";

/** Los dibujos de las versiones guardadas, para el historial. Los ve cualquier miembro (RLS). */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  try {
    const id = planIdOrThrow((await context.params).id);
    const from = Number(new URL(request.url).searchParams.get("desde") ?? 1);
    const db = await createServerSupabase();
    await requireListed(db, id);
    return Response.json({
      versions: await versionDocs(db, id, Number.isInteger(from) ? from : 1),
    });
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
}
