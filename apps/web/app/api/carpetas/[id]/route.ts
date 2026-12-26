import { idOrThrow, jsonBody, withFolders } from "../../../../lib/folders/http";
import { saveFicha, trashFolder } from "../../../../lib/folders/store";

type Context = { params: Promise<{ id: string }> };

/** La ficha completa, o `{ trashed: true | false }` para la papelera. */
export function PATCH(request: Request, { params }: Context): Promise<Response> {
  return withFolders(async ({ db, member }) => {
    const id = idOrThrow((await params).id);
    const body = await jsonBody(request);
    if (typeof body.trashed === "boolean") await trashFolder(db, member, id, body.trashed);
    else await saveFicha(db, member, id, body);
    return new Response(null, { status: 204 });
  });
}
