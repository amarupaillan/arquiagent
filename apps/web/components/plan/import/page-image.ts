import type { CadKind } from "../../../lib/imports/file-kind";
import type { Trace } from "../../../lib/imports/contract";
import { MAX_SIDE, toJpeg } from "../photo";
import type { Area } from "./snap";

/**
 * La página como imagen, para mirarla después al lado del plano y para que la IA la vea al corregir. De
 * un PDF, la página misma; de otro archivo, su dibujo. null: no se pudo, y el plano se crea igual.
 */
export async function pageImage(
  file: File,
  kind: CadKind,
  page: number,
  trace: Trace,
  area: Area | null,
): Promise<Blob | null> {
  const [x0, y0, x1, y1] = area ?? [0, 0, trace.width, trace.height];
  if (!(x1 > x0 && y1 > y0)) return null;
  const canvas = document.createElement("canvas");
  try {
    if (kind === "pdf") {
      const { openPdf } = await import("../../../lib/pdf-background");
      const pdf = await openPdf(await file.arrayBuffer());
      try {
        await pdf.draw(canvas, page, MAX_SIDE, {
          x0: x0 / trace.width,
          y0: y0 / trace.height,
          x1: x1 / trace.width,
          y1: y1 / trace.height,
        });
      } finally {
        pdf.close();
      }
      return await toJpeg(canvas);
    }
    drawTrace(canvas, trace, [x0, y0, x1, y1]);
    return await toJpeg(canvas);
  } catch {
    return null;
  }
}

function drawTrace(canvas: HTMLCanvasElement, trace: Trace, [x0, y0, x1, y1]: Area): void {
  const scale = MAX_SIDE / Math.max(x1 - x0, y1 - y0);
  canvas.width = Math.max(1, Math.round((x1 - x0) * scale));
  canvas.height = Math.max(1, Math.round((y1 - y0) * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
  context.lineWidth = 1.4 / scale;
  context.strokeStyle = "#17181a";
  context.beginPath();
  for (const path of trace.paths) {
    context.moveTo(path[0] ?? 0, path[1] ?? 0);
    for (let at = 2; at + 1 < path.length; at += 2)
      context.lineTo(path[at] ?? 0, path[at + 1] ?? 0);
  }
  context.stroke();
  context.fillStyle = "#17181a";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const { text, x, y, size, angle } of trace.texts) {
    context.save();
    context.translate(x, y);
    context.rotate((angle * Math.PI) / 180);
    // Letra de 100 y achicada: un tamaño menor que un píxel no se dibuja.
    context.scale(size / 100, size / 100);
    context.font = "130px sans-serif";
    context.fillText(text, 0, 0);
    context.restore();
  }
}
