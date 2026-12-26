import { jsonBody, withFolders } from "../../../lib/folders/http";
import { createFolder } from "../../../lib/folders/store";

/** Proyecto nuevo. `{ name, about?, location? }` */
export function POST(request: Request): Promise<Response> {
  return withFolders(async ({ db, member }) => {
    const id = await createFolder(db, member, await jsonBody(request));
    return Response.json({ id }, { status: 201 });
  });
}
