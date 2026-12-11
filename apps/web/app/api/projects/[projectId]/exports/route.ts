import { handleExport } from "../../../../../lib/exports/handle-export";
import { tokenClient } from "../../../../../lib/exports/token-client";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  const { projectId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = await handleExport({
    projectId,
    authorization: request.headers.get("authorization"),
    body,
    makeDb: tokenClient,
  });
  return Response.json(result.body, { status: result.status });
}
