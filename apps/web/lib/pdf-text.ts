import { getDocument } from "pdfjs-dist";

import { ensureWorker } from "./pdf-background";

const MAX_PAGES = 20;
const MAX_TEXT = 150_000;

/** Lo que dice un PDF, para leer sus datos. Vacío: es una foto de una hoja, o no se pudo abrir. */
export async function pdfText(file: Blob): Promise<string> {
  ensureWorker();
  const task = getDocument({ data: await file.arrayBuffer() });
  try {
    const document = await task.promise;
    let text = "";
    for (let i = 1; i <= Math.min(document.numPages, MAX_PAGES) && text.length < MAX_TEXT; i += 1) {
      const page = await document.getPage(i);
      const { items } = await page.getTextContent();
      text += items
        .map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : ""))
        .join("");
      text += "\n";
      page.cleanup();
    }
    return text.slice(0, MAX_TEXT);
  } catch {
    return "";
  } finally {
    await task.destroy();
  }
}
