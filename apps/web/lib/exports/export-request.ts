/**
 * Reglas de la petición "Exportar" (W15). Sin dependencias de Next ni de Supabase: se prueban
 * con Vitest. El formato DWG y el PDF están listados pero no disponibles hasta cerrar sus
 * decisiones pendientes (ver PR de W15).
 */

export const EXPORT_FORMATS = ["dxf", "dwg", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const AVAILABLE_EXPORT_FORMATS: readonly ExportFormat[] = ["dxf"];

export interface ExportRequest {
  revisionId: string;
  format: ExportFormat;
}

export type ExportRequestResult =
  { ok: true; value: ExportRequest } | { ok: false; status: 400; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function parseExportRequest(body: unknown): ExportRequestResult {
  if (typeof body !== "object" || body === null) {
    return { ok: false, status: 400, error: "Cuerpo inválido" };
  }
  const { revisionId, format } = body as Record<string, unknown>;
  if (!isUuid(revisionId)) {
    return { ok: false, status: 400, error: "revisionId debe ser un uuid" };
  }
  if (typeof format !== "string" || !(EXPORT_FORMATS as readonly string[]).includes(format)) {
    return { ok: false, status: 400, error: "formato desconocido" };
  }
  if (!AVAILABLE_EXPORT_FORMATS.includes(format as ExportFormat)) {
    return { ok: false, status: 400, error: `exportar ${format} aún no está disponible` };
  }
  return { ok: true, value: { revisionId, format: format as ExportFormat } };
}

/** Clave de idempotencia: una exportación por revisión y formato (mismo valor que el worker). */
export function exportIdemKey(request: ExportRequest): string {
  return `cad.export:${request.revisionId}:${request.format}`;
}
