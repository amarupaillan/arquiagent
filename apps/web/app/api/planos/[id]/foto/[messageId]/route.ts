import { getAccess } from "../../../../../../lib/auth/session";
import { jsonError } from "../../../../../../lib/http";
import { explain } from "../../../../../../lib/plans/api";
import { requireListed } from "../../../../../../lib/plans/store";
import { parseProjectId } from "../../../../../../lib/project-id";
import { createServerSupabase } from "../../../../../../lib/supabase/server";

/** Foto que acompañó a un mensaje. Nunca cambia, así que el iPad puede guardarla. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const params = await context.params;
  const planId = parseProjectId(params.id);
  const messageId = parseProjectId(params.messageId);
  const missing = jsonError(404, "NOT_FOUND", "Esa foto no existe.");
  if (planId === null || messageId === null) return missing;
  const db = await createServerSupabase();
  try {
    await requireListed(db, planId);
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
  const { data: message } = await db
    .from("intent")
    .select("snapshot_path")
    .eq("id", messageId)
    .eq("project_id", planId)
    .maybeSingle();
  if (!message?.snapshot_path) return missing;
  const { data: photo, error } = await db.storage.from("sources").download(message.snapshot_path);
  if (error || !photo) return missing;
  return new Response(photo.stream(), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(photo.size),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
