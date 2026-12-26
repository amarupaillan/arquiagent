import { openDocument, removeDocument } from "../../../../../../lib/folders/documents";
import { idOrThrow, withFolders } from "../../../../../../lib/folders/http";

type Context = { params: Promise<{ id: string; documentId: string }> };

const ids = async (params: Context["params"]): Promise<[string, string]> => {
  const { id, documentId } = await params;
  return [idOrThrow(id), idOrThrow(documentId, "Ese documento no existe.")];
};

/** Siempre como descarga: un SVG abierto en la misma dirección podría correr código. */
export function GET(_request: Request, { params }: Context): Promise<Response> {
  return withFolders(
    async ({ db, member }) => {
      const file = await openDocument(db, member, ...(await ids(params)));
      return new Response(file.data, {
        headers: {
          "Content-Type": file.mime,
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    },
    { read: true },
  );
}

export function DELETE(_request: Request, { params }: Context): Promise<Response> {
  return withFolders(async ({ db, member }) => {
    await removeDocument(db, member, ...(await ids(params)));
    return new Response(null, { status: 204 });
  });
}
