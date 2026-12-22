import { z } from "zod";

import { jsonError } from "../../../../../../../lib/http";
import { IMAGE_TYPES } from "../../../../../../../lib/library/fetch-file";
import { optionPhoto } from "../../../../../../../lib/library/store";
import { withDrawer } from "../../../../../../../lib/plans/api";

const Params = z.object({ id: z.uuid(), opcion: z.coerce.number().int().min(0).max(50) });

/** Foto de una opción encontrada, traída por el servidor. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; opcion: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const params = Params.safeParse(await context.params);
    if (!params.success) return jsonError(404, "NOT_FOUND", "Esa foto no existe.");
    const { bytes, format } = await optionPhoto(db, member, params.data.id, params.data.opcion);
    return new Response(new Blob([new Uint8Array(bytes)]), {
      headers: {
        "Content-Type": IMAGE_TYPES[format] ?? "application/octet-stream",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
