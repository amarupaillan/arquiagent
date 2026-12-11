// Validación de archivos fuente (D35). Dos pasos:
// 1. validateDeclaredSource: antes de subir, con nombre, tipo declarado y tamaño.
// 2. verifySourceContent: después de subir, con los primeros bytes del objeto leídos por el servidor.
// DXF y DWG se reconocen por extensión Y firma, aunque el navegador los declare como octet-stream.

export const SOURCE_MAX_BYTES = 50 * 1024 * 1024;

export const SOURCE_KINDS = ["png", "jpg", "webp", "pdf", "dxf", "dwg"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Fondos del proyecto: imágenes y PDF. Los CAD llegan por el flujo de importación. */
export const BACKGROUND_KINDS: readonly SourceKind[] = ["png", "jpg", "webp", "pdf"];

const EXTENSION_TO_KIND: Record<string, SourceKind> = {
  png: "png",
  jpg: "jpg",
  jpeg: "jpg",
  webp: "webp",
  pdf: "pdf",
  dxf: "dxf",
  dwg: "dwg",
};

const MIME_BY_KIND: Record<SourceKind, readonly string[]> = {
  png: ["image/png"],
  jpg: ["image/jpeg"],
  webp: ["image/webp"],
  pdf: ["application/pdf"],
  dxf: ["application/dxf", "application/x-dxf", "image/vnd.dxf"],
  dwg: ["application/acad", "application/x-acad", "application/x-dwg", "image/vnd.dwg"],
};

// Navegadores y sistemas operativos declaran DXF/DWG como octet-stream o vacío; se decide por firma.
const GENERIC_MIME = ["application/octet-stream", ""];

/**
 * Tipos MIME que acepta el bucket `sources` (migración 20261211120000; deben coincidir).
 * Sin application/octet-stream: al subir un DXF o DWG declarado así, la subida usa uno de los tipos
 * de MIME_BY_KIND (p. ej. image/vnd.dxf); si no, Storage la rechaza.
 */
export const SOURCE_ALLOWED_MIME_TYPES: readonly string[] = [
  ...new Set(Object.values(MIME_BY_KIND).flat()),
];

export type DeclaredSourceInput = {
  name: string;
  mime: string;
  size: number;
  /** Por defecto "source" (plano, DXF, DWG o PDF). "background" limita a fondos. */
  purpose?: "source" | "background";
};

export type DeclaredSourceResult = { ok: true; kind: SourceKind } | { ok: false; error: string };

export function kindFromFileName(name: string): SourceKind | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return EXTENSION_TO_KIND[name.slice(dot + 1).toLowerCase()] ?? null;
}

export function validateDeclaredSource(input: DeclaredSourceInput): DeclaredSourceResult {
  const purpose = input.purpose ?? "source";
  const kind = kindFromFileName(input.name);
  const allowedKinds = purpose === "background" ? BACKGROUND_KINDS : SOURCE_KINDS;
  if (kind === null || !allowedKinds.includes(kind)) {
    return {
      ok: false,
      error:
        purpose === "background"
          ? "Tipo de archivo no permitido. Use PNG, JPG, WEBP o PDF."
          : "Tipo de archivo no permitido. Use PNG, JPG, WEBP, PDF, DXF o DWG.",
    };
  }
  if (!Number.isInteger(input.size) || input.size <= 0) {
    return { ok: false, error: "El archivo está vacío." };
  }
  if (input.size > SOURCE_MAX_BYTES) {
    return { ok: false, error: "El archivo supera 50 MB." };
  }
  const mime = input.mime.toLowerCase();
  const declaredOk = GENERIC_MIME.includes(mime)
    ? kind === "dxf" || kind === "dwg"
    : MIME_BY_KIND[kind].includes(mime);
  if (!declaredOk) {
    return { ok: false, error: "El tipo declarado no corresponde a la extensión del archivo." };
  }
  return { ok: true, kind };
}

const ASCII = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, Math.min(end, bytes.length)));

const UTF8_BOM = [0xef, 0xbb, 0xbf];

/** Comprueba la firma del contenido. `head` son los primeros bytes del objeto ya subido. */
export function verifySourceContent(kind: SourceKind, head: Uint8Array): boolean {
  if (head.length === 0) return false;
  switch (kind) {
    case "png":
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b);
    case "jpg":
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case "webp":
      return ASCII(head, 0, 4) === "RIFF" && ASCII(head, 8, 12) === "WEBP";
    case "pdf":
      return ASCII(head, 0, 5) === "%PDF-";
    case "dwg":
      return /^AC10\d{2}/.test(ASCII(head, 0, 6));
    case "dxf": {
      const offset = head.length >= 3 && UTF8_BOM.every((b, i) => head[i] === b) ? 3 : 0;
      // Un DXF ASCII abre con el par de código "0" seguido de "SECTION".
      return /^\s*0\r?\n\s*SECTION\b/.test(ASCII(head, offset, offset + 256));
    }
  }
}
