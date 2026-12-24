import { z } from "zod";

import { getAccess } from "../../../../../../lib/auth/session";
import { jsonError } from "../../../../../../lib/http";
import { IMAGE_TYPES } from "../../../../../../lib/library/fetch-file";
import { openFile } from "../../../../../../lib/library/store";
import { explain } from "../../../../../../lib/plans/api";
import { createServerSupabase } from "../../../../../../lib/supabase/server";

const Params = z.object({ id: z.uuid(), tipo: z.enum(["foto", "modelo", "original"]) });

/** Foto o archivo 3D de un producto. No cambian: el iPad puede guardarlos. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; tipo: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const params = Params.safeParse(await context.params);
  if (!params.success) return jsonError(404, "NOT_FOUND", "Ese archivo no existe.");
  const { id, tipo } = params.data;
  try {
    const { blob, format } = await openFile(await createServerSupabase(), member, id, tipo);
    const type =
      IMAGE_TYPES[format] ?? (format === "glb" ? "model/gltf-binary" : "application/octet-stream");
    const shown = format === "glb" || Object.hasOwn(IMAGE_TYPES, format);
    return new Response(blob.stream(), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(blob.size),
        "Content-Disposition": shown ? "inline" : `attachment; filename="modelo.${format}"`,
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
