import { createClient } from "@supabase/supabase-js";

import { handleExport } from "../../../../../lib/exports/handle-export";
import { supabaseConfig } from "../../../../../lib/exports/supabase-config";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  const { projectId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const { url, anonKey } = supabaseConfig();
  const result = await handleExport({
    projectId,
    authorization: request.headers.get("authorization"),
    body,
    makeDb: (accessToken) =>
      createClient(url, anonKey, {
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      }),
  });
  return Response.json(result.body, { status: result.status });
}
