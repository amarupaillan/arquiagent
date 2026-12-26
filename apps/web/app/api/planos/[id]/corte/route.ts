import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { loadPlan } from "../../../../../lib/plans/store";
import { proposalFrom } from "../../../../../lib/section/proposal";
import { MAX_SECTION_BYTES, readSectionDxf } from "../../../../../lib/section/read-dxf";

/**
 * Lee un corte dibujado (DXF) y propone la forma del cielo, o pregunta lo que falta. No guarda el
 * archivo ni cambia el plano: la pantalla propone el cambio por el camino de siempre.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    if (!(await loadPlan(db, id, member.orgId))) {
      return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
    }
    // Sin el tamaño declarado no se lee: podría no terminar nunca. El formulario suma algo al archivo.
    const size = Number(request.headers.get("content-length") ?? Infinity);
    const tooLarge = "Ese archivo pesa más de 5 MB. Exporte solo el corte.";
    if (!(size <= MAX_SECTION_BYTES + 100_000)) return jsonError(413, "TOO_LARGE", tooLarge);
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".dxf")) {
      return jsonError(
        400,
        "INVALID",
        "Suba el corte en DXF. Todavía no leo fotos ni PDF de cortes.",
      );
    }
    if (file.size > MAX_SECTION_BYTES) {
      return jsonError(413, "TOO_LARGE", tooLarge);
    }
    const reading = await readSectionDxf(new Uint8Array(await file.arrayBuffer()));
    return Response.json(proposalFrom(reading));
  });
}
