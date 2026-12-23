import { z } from "zod";

import { getAccess } from "../../../../../../lib/auth/session";
import { jsonError } from "../../../../../../lib/http";
import { IMAGE_TYPES } from "../../../../../../lib/library/fetch-file";
import { openItemFile } from "../../../../../../lib/library/intake/keep";
import { explain } from "../../../../../../lib/plans/api";
import { createServerSupabase } from "../../../../../../lib/supabase/server";

const Params = z.object({ id: z.uuid(), archivo: z.uuid() });

/** Un archivo de los que trajo la persona para un equipo. Solo una foto se muestra; lo demás se baja. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; archivo: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const params = Params.safeParse(await context.params);
  if (!params.success) return jsonError(404, "NOT_FOUND", "Ese archivo no existe.");
  const { id, archivo } = params.data;
  try {
    const { blob, format } = await openItemFile(await createServerSupabase(), member, id, archivo);
    const image = IMAGE_TYPES[format];
    return new Response(blob.stream(), {
      headers: {
        "Content-Type": image ?? "application/octet-stream",
        "Content-Length": String(blob.size),
        "Content-Disposition": image
          ? "inline"
          : `attachment; filename="archivo.${format.replace(/[^a-z\d]/g, "")}"`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
}
