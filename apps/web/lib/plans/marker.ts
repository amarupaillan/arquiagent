import "server-only";

import type { Db } from "./store";

interface MarkerParts {
  revision: { id: string } | null | undefined;
  intent: { id: string } | null | undefined;
  proposal: { id: string; status: string } | null | undefined;
}

/** Huella de lo último que pasó en un plano. Si cambia, la pantalla vuelve a pedir el plano. */
export const markerOf = (parts: MarkerParts): string =>
  [
    parts.revision?.id ?? "",
    parts.intent?.id ?? "",
    parts.proposal ? `${parts.proposal.id}:${parts.proposal.status}` : "",
  ].join("|");

/** null: el plano no existe o la persona no puede verlo. */
export async function loadMarker(db: Db, planId: string): Promise<string | null> {
  const [project, revision, intent, proposal] = await Promise.all([
    db.from("project").select("id").eq("id", planId).maybeSingle(),
    db
      .from("revision")
      .select("id")
      .eq("project_id", planId)
      .eq("kind", "plan")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("intent")
      .select("id")
      .eq("project_id", planId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("proposal")
      .select("id, status")
      .eq("project_id", planId)
      .eq("source", "sketch")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!project.data) return null;
  return markerOf({ revision: revision.data, intent: intent.data, proposal: proposal.data });
}
