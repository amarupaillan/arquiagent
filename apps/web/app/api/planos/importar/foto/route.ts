import {
  fileKind,
  HEAD_BYTES,
  IMPORT_MAX_BYTES,
  TOO_BIG,
} from "../../../../../lib/imports/file-kind";
import { formOf } from "../../../../../lib/imports/form";
import { photoToJpeg } from "../../../../../lib/imports/read-file";
import { withDrawer } from "../../../../../lib/plans/api";
import { PlanError } from "../../../../../lib/plans/errors";

/** Pasa a JPG una foto HEIC o TIFF que el navegador no sabe abrir. No guarda nada. */
export function POST(request: Request): Promise<Response> {
  return withDrawer(async () => {
    const file = (await formOf(request)).get("file");
    if (!(file instanceof Blob)) throw new PlanError(400, "INVALID", "Elija una foto.");
    if (file.size > IMPORT_MAX_BYTES) throw new PlanError(413, "TOO_BIG", TOO_BIG);
    const kind = fileKind(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
    if (kind !== "heic" && kind !== "tiff") {
      throw new PlanError(400, "FILE", "Esa foto no es HEIC ni TIFF.");
    }
    const jpeg = await photoToJpeg(new Uint8Array(await file.arrayBuffer()), {
      signal: request.signal,
    });
    return new Response(new Uint8Array(jpeg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  });
}
