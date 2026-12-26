import { jsonError } from "../../../../../lib/http";
import { IntakeRequest, keepFile } from "../../../../../lib/library/intake/keep";
import { MODEL_MAX } from "../../../../../lib/library/store";
import { withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";

/** El archivo, con lo que se leyó de él y el resto del formulario. */
const BODY_MAX = MODEL_MAX + 2 * 1024 * 1024;

/** Guarda un archivo que trajo la persona en su equipo. Van de a uno: un ZIP se abre en el navegador. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) {
        return jsonError(
          413,
          "TOO_BIG",
          "Pesa más de 50 MB, que es el máximo. Pida una versión más liviana.",
        );
      }
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      const said = IntakeRequest.safeParse(parsed(form?.get("request")));
      if (!(file instanceof Blob) || !said.success) {
        return jsonError(400, "INVALID", "Falta decir de qué equipo es, o quién dio el permiso.");
      }
      if (file.size > MODEL_MAX)
        return jsonError(
          413,
          "TOO_BIG",
          "Pesa más de 50 MB, que es el máximo. Pida una versión más liviana.",
        );
      const bytes = new Uint8Array(await file.arrayBuffer());
      return Response.json(await keepFile(db, member, bytes, said.data));
    }),
  );
}

function parsed(raw: unknown): unknown {
  try {
    return typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
