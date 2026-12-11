// Rutas de Storage. Convención de W09 (supabase/migrations/20261209120400_storage.sql):
// "<org_uuid>/<project_uuid>/<archivo>". Este módulo solo construye y valida nombres;
// la autorización la hace RLS en la base.

import { SOURCE_MAX_BYTES } from "./source-files";

const ALLOWED_BACKGROUND_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

// Límite D35 (50 MB por archivo); misma constante que el bucket `sources`.
export const BACKGROUND_MAX_BYTES = SOURCE_MAX_BYTES;

// D35: URL firmada de lectura de 15 minutos (mismos permisos de lectura que RLS de Storage).
export const SIGNED_READ_SECONDS = 15 * 60;

export function extensionForMime(mime: string): string | null {
  return ALLOWED_BACKGROUND_TYPES[mime] ?? null;
}

export function isAllowedBackgroundMime(mime: string): boolean {
  return extensionForMime(mime) !== null;
}

/** Nombre sin rutas ni caracteres peligrosos: solo a-z, 0-9, punto, guion y guion bajo. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+/, "")
    .replace(/[.-]+$/, "")
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : "archivo";
}

export type BackgroundPathInput = {
  orgId: string;
  projectId: string;
  fileName: string;
  mime: string;
  token: string;
};

/** Ruta del fondo. La extensión sale del tipo MIME validado, nunca del nombre del cliente. */
export function backgroundObjectPath(input: BackgroundPathInput): string {
  const extension = extensionForMime(input.mime);
  if (extension === null) {
    throw new Error(`Tipo de archivo no permitido para el fondo: ${input.mime}`);
  }
  const token = input.token.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (token.length === 0) {
    throw new Error("El token de la ruta está vacío.");
  }
  // sanitizeFileName() quita la extensión del nombre original; aquí solo importa el nombre base.
  const stem = sanitizeFileName(input.fileName).replace(/\.[a-z0-9]+$/, "") || "background";
  return `${input.orgId}/${input.projectId}/background-${token}-${stem}.${extension}`;
}

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Ruta relativa segura: segmentos no vacíos, sin "." ni "..", sin barra inicial ni final. */
export function isSafeObjectPath(path: string): boolean {
  if (path.length === 0 || path.length > 512) return false;
  const segments = path.split("/");
  return segments.every((segment) => SEGMENT.test(segment) && segment !== "." && segment !== "..");
}

/** La ruta pertenece a esa organización y proyecto. */
export function isPathInProject(path: string, orgId: string, projectId: string): boolean {
  return isSafeObjectPath(path) && path.startsWith(`${orgId}/${projectId}/`);
}
