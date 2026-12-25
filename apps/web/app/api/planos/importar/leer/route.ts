import { formOf, readUpload } from "../../../../../lib/imports/form";
import { readCadFileKept } from "../../../../../lib/imports/read-kept";
import { keepAlive } from "../../../../../lib/imports/slow";
import { withDrawer } from "../../../../../lib/plans/api";

/** Lee un archivo de CAD y devuelve lo que entendió. No guarda nada. */
export function POST(request: Request): Promise<Response> {
  return keepAlive(
    withDrawer(async () => {
      const { bytes, kind, request: asked } = await readUpload(await formOf(request));
      return Response.json(await readCadFileKept(bytes, kind, asked, { signal: request.signal }));
    }),
  );
}
