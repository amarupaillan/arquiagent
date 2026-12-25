// Lectura y render de la primera página de un PDF con pdf.js. Solo se usa en el navegador.
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";

let workerReady = false;

export function ensureWorker(): void {
  if (workerReady) return;
  GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  workerReady = true;
}

/** Tamaño de la página 1 en puntos PDF (1/72 in). */
export async function pdfFirstPageSize(
  bytes: ArrayBuffer,
): Promise<{ width: number; height: number }> {
  ensureWorker();
  const task = getDocument({ data: bytes.slice(0) });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    return { width: viewport.width, height: viewport.height };
  } finally {
    await task.destroy();
  }
}

/** Dibuja la página 1 en un canvas con el ancho pedido (píxeles). */
export async function renderPdfFirstPage(
  canvas: HTMLCanvasElement,
  bytes: ArrayBuffer,
  targetWidthPx: number,
): Promise<void> {
  ensureWorker();
  const task = getDocument({ data: bytes.slice(0) });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: targetWidthPx / base.width });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("El navegador no permite dibujar el PDF.");
    await page.render({ canvasContext: context, viewport, canvas }).promise;
  } finally {
    await task.destroy();
  }
}

/** Zona de una página, en partes de su ancho y su alto (0 a 1). */
export interface PageZone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const FULL: PageZone = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** Un PDF abierto, para dibujar varias páginas sin leerlo de nuevo. Quien lo abre lo cierra. */
export interface OpenPdf {
  /** Dibuja una página (desde 0), o una zona suya, con el lado mayor de `side` píxeles. */
  draw(canvas: HTMLCanvasElement, page: number, side: number, zone?: PageZone): Promise<void>;
  close(): void;
}

export async function openPdf(bytes: ArrayBuffer): Promise<OpenPdf> {
  ensureWorker();
  const task = getDocument({ data: bytes });
  const close = (): void => void task.destroy();
  try {
    const document = await task.promise;
    return {
      close,
      async draw(canvas, index, side, zone = FULL) {
        const page = await document.getPage(index + 1);
        const base = page.getViewport({ scale: 1 });
        const width = base.width * (zone.x1 - zone.x0);
        const height = base.height * (zone.y1 - zone.y0);
        const scale = side / Math.max(width, height);
        const viewport = page.getViewport({
          scale,
          offsetX: -zone.x0 * base.width * scale,
          offsetY: -zone.y0 * base.height * scale,
        });
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("El navegador no permite dibujar el PDF.");
        await page.render({ canvasContext: context, viewport, canvas }).promise;
        page.cleanup();
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
