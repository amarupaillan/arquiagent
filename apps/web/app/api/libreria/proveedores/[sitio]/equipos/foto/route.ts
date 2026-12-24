import { jsonError } from "../../../../../../../lib/http";
import { fetchFile, formatOf, IMAGE_TYPES } from "../../../../../../../lib/library/fetch-file";
import { photoOf } from "../../../../../../../lib/library/portal/service";
import { PHOTO_MAX } from "../../../../../../../lib/library/store";
import { withDrawer } from "../../../../../../../lib/plans/api";

/** Foto de un equipo que se trajo. Solo las de esa lista: no abre cualquier dirección. */
export async function GET(
  request: Request,
  context: { params: Promise<{ sitio: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const wanted = new URL(request.url).searchParams.get("de") ?? "";
    const photo = await photoOf(db, member, (await context.params).sitio, wanted);
    const bytes = photo ? await fetchFile(photo, { max: PHOTO_MAX }) : null;
    const type = bytes ? IMAGE_TYPES[formatOf(bytes) ?? ""] : undefined;
    if (!bytes || !type) return jsonError(404, "NOT_FOUND", "Esa foto no está.");
    return new Response(new Blob([new Uint8Array(bytes)]), {
      headers: {
        "Content-Type": type,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
