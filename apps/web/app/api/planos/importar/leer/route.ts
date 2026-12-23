import { formOf, readUpload } from "../../../../../lib/imports/form";
import { readCadFile } from "../../../../../lib/imports/read-file";
import { keepAlive } from "../../../../../lib/imports/slow";
import { withDrawer } from "../../../../../lib/plans/api";

/** Lee un PDF o DXF de CAD y devuelve lo que entendió. No guarda nada. */
export function POST(request: Request): Promise<Response> {
  return keepAlive(
    withDrawer(async () => {
      const { bytes, kind, request: asked } = await readUpload(await formOf(request));
      return Response.json(await readCadFile(bytes, kind, asked, { signal: request.signal }));
    }),
  );
}
