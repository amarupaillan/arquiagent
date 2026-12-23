import { resolve } from "node:path";

import { convertModel, isConvertible } from "@arquiagent/model-convert";

import type { Dims } from "./types";

/**
 * Pasa a GLB el archivo 3D de un fabricante. null: ese tipo no se convierte o el archivo no se pudo
 * leer, y la pieza se sigue dibujando con la forma genérica y sus medidas.
 */
export async function convertFile(
  bytes: Uint8Array,
  format: string,
  dims: Dims | null,
): Promise<Uint8Array | null> {
  if (!isConvertible(format)) return null;
  try {
    const answer = await convertModel(bytes, format, {
      like: dims ?? undefined,
      // Next mueve el código al construir: el programa se busca desde la carpeta de la app.
      program: resolve(
        /* turbopackIgnore: true */ process.cwd(),
        "../../packages/model-convert/src/main.ts",
      ),
    });
    if ("glb" in answer) return answer.glb;
    console.error(JSON.stringify({ event: "library_convert_failed", format, why: answer.why }));
  } catch {
    // Falta el convertidor o Node no lo pudo abrir. El producto se guarda igual.
    console.error(JSON.stringify({ event: "library_convert_missing", format }));
  }
  return null;
}
