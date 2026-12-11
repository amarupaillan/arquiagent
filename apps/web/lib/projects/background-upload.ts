import { backgroundObjectPath } from "./storage-paths";
import { validateDeclaredSource } from "./source-files";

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
  const declared = validateDeclaredSource({
    name: request.fileName,
    mime: request.mime,
    size: request.size,
    purpose: "background",
  });
  if (!declared.ok) {
    return { ok: false, error: declared.error };
  }
  try {
    const path = backgroundObjectPath(request);
    return { ok: true, path };
  } catch {
    return { ok: false, error: "No pudimos preparar la subida. Intente de nuevo." };
  }
}
