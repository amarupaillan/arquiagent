import { jsonError } from "../../../../../../lib/http";
import { photoStore } from "../../../../../../lib/photos/store";
import { planIdOrThrow, withDrawer } from "../../../../../../lib/plans/api";
import { loadPlan } from "../../../../../../lib/plans/store";

/** Una foto guardada. Nunca cambia. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; photoId: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const params = await context.params;
    const planId = planIdOrThrow(params.id);
    const plan = await loadPlan(db, planId, member.orgId);
    const image =
      plan && (await photoStore()?.image({ orgId: member.orgId, planId }, params.photoId));
    if (!image) return jsonError(404, "NOT_FOUND", "Esa foto no existe.");
    return new Response(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(image.byteLength),
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
