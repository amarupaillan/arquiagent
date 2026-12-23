import { loadComparison } from "../../../../../lib/compare/load";
import {
  compareFileName,
  comparePayload,
  FORM_MAX,
  readSheetForm,
  type SheetSide,
} from "../../../../../lib/compare/sheet";
import { NO_SCENES } from "../../../../../lib/compare/comparison";
import type { ComparedVersion } from "../../../../../lib/compare/load";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { PlanError } from "../../../../../lib/plans/errors";
import { noticePage } from "../../../../../lib/plans/notice";
import { renderSheet } from "../../../../../lib/plans/sheet-file";
import { hasPlan } from "../../../../../lib/sketch/prompt";

const sideOf = ({ version, doc }: ComparedVersion): SheetSide => ({
  seq: version.seq,
  at: version.at === undefined ? null : new Date(version.at),
  doc,
});

/**
 * El PDF de una comparación, para el cliente. Es un POST porque las fotos de la maqueta y las
 * terminaciones viven en el navegador, pero no guarda ni cambia nada.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    // Sin el tamaño declarado no se lee: podría no terminar nunca.
    const size = Number(request.headers.get("content-length") ?? Infinity);
    if (!(size <= FORM_MAX)) {
      throw new PlanError(413, "TOO_BIG", "Las fotos de la maqueta pesan demasiado.");
    }
    const form = readSheetForm(await request.formData());
    if (!form) {
      throw new PlanError(400, "INVALID", "Vuelva a abrir la comparación y pida el PDF de nuevo.");
    }
    const loaded = await loadComparison(db, member.orgId, id, {
      before: form.antes,
      after: form.despues,
    });
    if (!loaded?.pair) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
    const { before, after } = loaded.pair;
    if (!hasPlan(before.doc) && !hasPlan(after.doc)) {
      throw new PlanError(409, "EMPTY", "Las dos versiones están en blanco.");
    }
    const org = await db.from("org").select("name").eq("id", member.orgId).maybeSingle();
    const payload = comparePayload({
      company: org.data?.name ?? "",
      name: loaded.plan.name,
      before: sideOf(before),
      after: sideOf(after),
      scenes: form.terminaciones ?? NO_SCENES,
      pictures: form.fotos,
    });
    try {
      const file = await renderSheet(payload, process.env, "compare_sheet");
      const name = compareFileName(loaded.plan.name, before.version.seq, after.version.seq);
      return new Response(file, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(file.byteLength),
          "Content-Disposition": `inline; filename="${name}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "desconocido";
      console.error(JSON.stringify({ event: "compare_export_failed", reason }));
      throw new PlanError(
        500,
        "EXPORT_FAILED",
        "No pude hacer el PDF. Cierre esta página y vuelva a intentarlo.",
      );
    }
  }, noticePage);
}
