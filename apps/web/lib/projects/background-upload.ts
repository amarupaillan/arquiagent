import { BACKGROUND_MAX_BYTES, backgroundObjectPath, extensionForMime } from "./storage-paths";

export type BackgroundUploadRequest = {
  orgId: string;
  projectId: string;
  fileName: string;
  mime: string;
  size: number;
  /** Token generado en el servidor (no lo elige el cliente). */
  token: string;
};

export type BackgroundUploadPlan = { ok: true; path: string } | { ok: false; error: string };

/**
 * Valida una subida ANTES de que el navegador escriba en Storage. Así un actor que no debe subir
 * no deja objetos huérfanos: no existe política de UPDATE/DELETE para limpiarlos después.
 */
export function planBackgroundUpload(request: BackgroundUploadRequest): BackgroundUploadPlan {
  if (extensionForMime(request.mime) === null) {
    return { ok: false, error: "Tipo de archivo no permitido. Use PNG, JPG, WEBP o PDF." };
  }
  if (!Number.isInteger(request.size) || request.size <= 0) {
    return { ok: false, error: "El archivo está vacío." };
  }
  if (request.size > BACKGROUND_MAX_BYTES) {
    return { ok: false, error: "El archivo supera 100 MB." };
  }
  try {
    const path = backgroundObjectPath(request);
    return { ok: true, path };
  } catch {
    return { ok: false, error: "No pudimos preparar la subida. Intente de nuevo." };
  }
}
