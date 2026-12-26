import { resolve } from "node:path";

import { convertModel, type Format, isConvertible } from "@arquiagent/model-convert";

import { isCad, readCad } from "./read-cad";
import type { Dims } from "./types";

const CAD_MS = 120_000;
const WHY = {
  flat: "flat",
  apart: "apart",
  damaged: "broken",
  empty: "broken",
  too_big: "heavy",
  too_heavy: "heavy",
  too_slow: "heavy",
  out_of_memory: "heavy",
} as const;

/**
 * `flat`: es un dibujo plano. `partial`: se convirtió, pero al equipo le faltan partes. `unitless`: no
 * dice en qué unidad está, y se leyó en milímetros. `apart`: sus datos están en otros archivos.
 * `broken`: no se pudo leer, por el archivo o por nosotros. `heavy`: tiene más detalle del que se puede mostrar.
 */
export const TOLD = ["flat", "partial", "unitless", "apart", "broken", "heavy"] as const;
export type Told = (typeof TOLD)[number];

/**
 * Pasa a GLB el archivo 3D de un fabricante. null: ese tipo no se convierte o el archivo no se pudo
 * leer, y la pieza se sigue dibujando con la forma genérica y sus medidas.
 */
export async function convertFile(
  bytes: Uint8Array,
  format: string,
  dims: Dims | null,
  /** Lo que conviene decirle a la persona. */
  tell: (said: Told) => void = () => undefined,
): Promise<Uint8Array | null> {
  const cad = isCad(format) ? format : null;
  if (cad === null && !isConvertible(format)) return null;
  try {
    const read = cad ? await readCad(bytes, cad) : { parts: bytes, lost: 0, unitless: false };
    if ("why" in read) {
      tell(WHY[read.why]);
      return failed(format, read.why);
    }
    const answer = await convertModel(read.parts, cad ? "parts" : (format as Format), {
      like: dims ?? undefined,
      // Un equipo con todos sus tornillos demora medio minuto.
      ...(cad ? { milliseconds: CAD_MS } : {}),
      // Next mueve el código al construir: el programa se busca desde la carpeta de la app.
      program: resolve(
        /* turbopackIgnore: true */ process.cwd(),
        "../../packages/model-convert/src/main.ts",
      ),
    });
    if ("glb" in answer) {
      const { lost } = read;
      if (lost > 0) {
        tell("partial");
        console.warn(JSON.stringify({ event: "library_convert_partial", format, lost }));
      } else if (read.unitless) {
        tell("unitless");
      }
      return answer.glb;
    }
    tell(WHY[answer.why]);
    return failed(format, answer.why);
  } catch {
    // Falta el convertidor o Node no lo pudo abrir. El producto se guarda igual.
    console.error(JSON.stringify({ event: "library_convert_missing", format }));
  }
  return null;
}

function failed(format: string, why: string): null {
  console.error(JSON.stringify({ event: "library_convert_failed", format, why }));
  return null;
}
