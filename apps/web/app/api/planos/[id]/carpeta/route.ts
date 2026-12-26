import { idOrThrow, jsonBody, withFolders } from "../../../../../lib/folders/http";
import { movePlan } from "../../../../../lib/folders/store";

type Context = { params: Promise<{ id: string }> };

/** `{ folderId }` mete el plano en un proyecto; `{ folderId: null }` lo deja suelto. */
export function PUT(request: Request, { params }: Context): Promise<Response> {
  return withFolders(async ({ db, member }) => {
    const planId = idOrThrow((await params).id, "Ese plano no existe.");
    const { folderId } = await jsonBody(request);
    await movePlan(db, member, planId, folderId === null ? null : idOrThrow(folderId));
    return new Response(null, { status: 204 });
  });
}
