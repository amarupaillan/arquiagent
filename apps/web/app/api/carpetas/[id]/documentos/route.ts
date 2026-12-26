import { addDocument } from "../../../../../lib/folders/documents";
import { idOrThrow, withFolders } from "../../../../../lib/folders/http";
import { DOCUMENT_MAX_BYTES, isDocumentKind } from "../../../../../lib/folders/types";
import { jsonError } from "../../../../../lib/http";

type Context = { params: Promise<{ id: string }> };

/**
 * Sube un documento: `multipart` con `file` y `kind`. Contesta `{ document, already }`: 201 si quedó
 * guardado, 200 si ese mismo archivo ya estaba en el proyecto.
 */
export function POST(request: Request, { params }: Context): Promise<Response> {
  return withFolders(async ({ db, member }) => {
    const folderId = idOrThrow((await params).id);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const kind = form?.get("kind");
    if (!(file instanceof File) || !isDocumentKind(kind)) {
      return jsonError(400, "BAD_INPUT", "Elija un archivo y qué tipo de documento es.");
    }
    if (file.size > DOCUMENT_MAX_BYTES) {
      return jsonError(400, "BAD_INPUT", "El archivo supera 50 MB.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const added = await addDocument(db, member, folderId, kind, { name: file.name, bytes });
    return Response.json(added, { status: added.already ? 200 : 201 });
  });
}
