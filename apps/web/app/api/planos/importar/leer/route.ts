import { formOf, readUpload } from "../../../../../lib/imports/form";
import { NDJSON } from "../../../../../lib/imports/progress";
import { readCadFileKept } from "../../../../../lib/imports/read-kept";
import { keepAlive } from "../../../../../lib/imports/slow";
import { progressResponse } from "../../../../../lib/imports/stream";
import { withDrawer } from "../../../../../lib/plans/api";

/**
 * Lee un archivo de CAD y devuelve lo que entendió. No guarda nada. Si se pide NDJSON, va contando el
 * avance; si no, contesta una sola vez al terminar.
 */
export function POST(request: Request): Promise<Response> {
  const counting = request.headers.get("accept")?.includes(NDJSON) ?? false;
  const reply = withDrawer(async () => {
    const { bytes, kind, request: asked } = await readUpload(await formOf(request));
    if (counting) {
      return progressResponse(
        (onProgress, signal) => readCadFileKept(bytes, kind, asked, { signal, onProgress }),
        request.signal,
      );
    }
    return Response.json(await readCadFileKept(bytes, kind, asked, { signal: request.signal }));
  });
  return counting ? reply : keepAlive(reply);
}
