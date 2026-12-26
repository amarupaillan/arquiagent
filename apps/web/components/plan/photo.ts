/** Prepara la foto en el navegador: la endereza, la achica y la deja siempre en JPEG. */

import { fileKind, HEAD_BYTES } from "../../lib/imports/file-kind";

export const MAX_SIDE = 2200;
const QUALITY = 0.86;

export interface PreparedPhoto {
  blob: Blob;
  /** Dirección local para mostrarla. Quien la usa la libera con `URL.revokeObjectURL`. */
  url: string;
}

export const PHOTO_FAILED =
  "No pude abrir esa foto: no es una imagen, o está dañada. Guárdela como JPG o mande una captura de pantalla.";
const PDF_FAILED =
  "No pude abrir ese PDF: está dañado o tiene clave. Guárdelo de nuevo sin clave, o mande una captura de pantalla.";
/** El motivo, escrito para la persona. */
export class PhotoError extends Error {}

export const PHOTO_ACCEPT = "image/*,application/pdf";

/** `page`: qué página de un PDF, desde 0. */
export async function preparePhoto(file: File, page = 0): Promise<PreparedPhoto> {
  const canvas = document.createElement("canvas");
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    const { openPdf } = await import("../../lib/pdf-background");
    const pdf = await openPdf(await file.arrayBuffer()).catch(() => {
      throw new PhotoError(PDF_FAILED);
    });
    try {
      await pdf.draw(canvas, page, MAX_SIDE);
    } finally {
      pdf.close();
    }
  } else {
    const source = await decode(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    // Los dibujos exportados desde el iPad pueden venir con fondo transparente.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    if ("close" in source) source.close();
  }
  const blob = await toJpeg(canvas);
  return { blob, url: URL.createObjectURL(blob) };
}

export async function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", QUALITY),
  );
  if (!blob) throw new Error("jpeg");
  return blob;
}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    // Safari no abre algunos formatos con createImageBitmap, pero sí como imagen.
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } catch (error) {
      // HEIC y TIFF: Safari los abre, los demás no. Los convierte el servidor.
      const jpeg = await convertedPhoto(file);
      if (jpeg === null) throw error;
      return await createImageBitmap(jpeg);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function convertedPhoto(file: File): Promise<Blob | null> {
  const kind = fileKind(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (kind !== "heic" && kind !== "tiff") return null;
  const form = new FormData();
  form.set("file", file, file.name);
  const response = await fetch("/api/planos/importar/foto", { method: "POST", body: form });
  if (response.ok) return await response.blob();
  const said = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new PhotoError(said?.error?.message ?? PHOTO_FAILED);
}
