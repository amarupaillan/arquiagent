/** Qué archivo es, por su contenido: el nombre y el tipo que declara el navegador no se creen. */

export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;
/** Con esto alcanza para reconocerlo: algunos programas escriben comentarios antes del dibujo. */
export const HEAD_BYTES = 8192;

export type CadKind = "pdf" | "dxf";
export type FileKind = CadKind | "dwg" | "jpeg" | "other";

export const DWG_MESSAGE = "Ese archivo es DWG. Ábralo en su CAD y guárdelo como DXF.";
export const TOO_BIG =
  "El archivo pesa más de 50 MB. Guarde solo la página o la parte que necesita.";
export const NOT_CAD = "Ese archivo no es un PDF ni un DXF que pueda leer.";

const latin = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

/** `head`: los primeros bytes del archivo (`HEAD_BYTES`). */
export function fileKind(head: Uint8Array): FileKind {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  const text = latin(head.subarray(0, HEAD_BYTES));
  if (/^AC10\d\d/.test(text)) return "dwg";
  if (text.slice(0, 1024).includes("%PDF-")) return "pdf";
  if (text.startsWith("AutoCAD Binary DXF")) return "dxf";
  return isTextDxf(text) ? "dxf" : "other";
}

/** Un DXF son pares de líneas, código y valor. Abre con `0/SECTION`, a veces tras comentarios (999). */
function isTextDxf(text: string): boolean {
  const lines = text.replace(/^\xef\xbb\xbf/, "").split(/\r\n|\r|\n/);
  for (let at = 0; at + 1 < lines.length; at += 2) {
    const code = (lines[at] ?? "").trim();
    if (code === "999") continue;
    return code === "0" && (lines[at + 1] ?? "").trim() === "SECTION";
  }
  return false;
}

/** Motivo para no leerlo, en palabras simples. null: es un PDF o un DXF. */
export function refusal(kind: FileKind, size: number): string | null {
  if (size === 0) return "Ese archivo está vacío.";
  if (kind === "dwg") return DWG_MESSAGE;
  if (kind !== "pdf" && kind !== "dxf") return NOT_CAD;
  return size > IMPORT_MAX_BYTES ? TOO_BIG : null;
}
