import { howToExport } from "./formats.ts";

/** Qué archivo es, por su contenido: el nombre y el tipo que declara el navegador no se creen. */

export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;
/** Con esto alcanza para reconocerlo: algunos programas escriben comentarios antes del dibujo. */
export const HEAD_BYTES = 8192;

/** Los que lee el servidor. Un DWF llega convertido en PDF (`dwf.ts`). */
export const CAD_KINDS = ["pdf", "dxf", "dwg", "dwfx", "svg"] as const;
export type CadKind = (typeof CAD_KINDS)[number];
export type FileKind = CadKind | "dwf" | "jpeg" | "heic" | "tiff" | "other";
export const isCad = (kind: FileKind): kind is CadKind =>
  (CAD_KINDS as readonly string[]).includes(kind);

export const TOO_BIG =
  "El archivo pesa más de 50 MB, que es el máximo. Guarde solo la página o la parte que necesita.";
export const NOT_CAD =
  "No puedo leer ese archivo: no es un plano ni una foto que conozca, o está dañado. En el programa donde lo hizo, guárdelo como PDF o como DXF.";
const DWF_FIRST = "Vuelva a elegir el DWF: hay que convertirlo antes de leerlo.";

const latin = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

/** `head`: los primeros bytes del archivo (`HEAD_BYTES`). El nombre solo se mira en un zip. */
export function fileKind(head: Uint8Array, fileName = ""): FileKind {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  const text = latin(head.subarray(0, HEAD_BYTES));
  if (/^AC10\d\d/.test(text)) return "dwg";
  if (text.startsWith("(DWF V")) return "dwf";
  if (text.startsWith("PK\x03\x04"))
    return /\.(?:dwfx|xps|oxps)$/i.test(fileName) ? "dwfx" : "other";
  if (/^(?:II\*\0|MM\0\*)/.test(text)) return "tiff";
  if (/^.{4}ftyp(?:hei[cxms]|hev[cx]|mif1|msf1)/s.test(text)) return "heic";
  if (text.slice(0, 1024).includes("%PDF-")) return "pdf";
  if (text.startsWith("AutoCAD Binary DXF")) return "dxf";
  if (/^(?:\xef\xbb\xbf)?\s*</.test(text) && /<svg[\s>]/.test(text)) return "svg";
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

/** Motivo para no leerlo como plano de CAD, en palabras simples. null: se puede leer. */
export function refusal(
  kind: FileKind,
  size: number,
  head: Uint8Array = new Uint8Array(),
  fileName = "",
): string | null {
  if (size === 0)
    return "Ese archivo está vacío: no trae nada adentro. Guárdelo de nuevo en su programa y súbalo otra vez.";
  if (kind === "dwf") return DWF_FIRST;
  if (!isCad(kind)) return howToExport(latin(head), fileName) ?? NOT_CAD;
  return size > IMPORT_MAX_BYTES ? TOO_BIG : null;
}
