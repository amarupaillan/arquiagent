import { convertWithOptions } from "dwgpdf";

/**
 * Un DWF pasa a PDF en el navegador, con `dwgpdf` (MIT, WebAssembly). Ese conversor no respeta el tamaño
 * de la hoja: el PDF va marcado para que el lector no le crea a la escala impresa (`pdf_source.RESIZED`).
 */
export const RESIZED = "arquiagent-dwf";

export async function dwfToPdf(file: File): Promise<File> {
  const pdf = convertWithOptions(new Uint8Array(await file.arrayBuffer()), {
    margin_pt: 0,
    metadata: { creator: RESIZED },
  });
  // Conserva el nombre: es el archivo que la persona reconoce.
  return new File([new Uint8Array(pdf)], file.name, { type: "application/pdf" });
}
