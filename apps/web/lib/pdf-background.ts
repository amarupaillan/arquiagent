// Lectura y render de la primera página de un PDF con pdf.js. Solo se usa en el navegador.
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";

let workerReady = false;

function ensureWorker(): void {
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
