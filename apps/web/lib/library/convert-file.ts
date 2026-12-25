import { resolve } from "node:path";

import { convertModel, type Format, isConvertible } from "@arquiagent/model-convert";

import { readDwg } from "./read-dwg";
import type { Dims } from "./types";

const DWG_MS = 120_000;

/**
 * `flat`: es un dibujo plano. `partial`: se convirtió, pero al equipo le faltan partes. `unitless`: no
 * dice en qué unidad está, y se leyó en milímetros.
 */
export const TOLD = ["flat", "partial", "unitless"] as const;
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
  if (format !== "dwg" && !isConvertible(format)) return null;
  try {
    const read =
      format === "dwg" ? await readDwg(bytes) : { parts: bytes, lost: 0, unitless: false };
    if ("why" in read) {
      if (read.why === "flat") tell("flat");
      return failed(format, read.why);
    }
    const answer = await convertModel(read.parts, format === "dwg" ? "parts" : (format as Format), {
      like: dims ?? undefined,
      // Un equipo con todos sus tornillos demora medio minuto.
      ...(format === "dwg" ? { milliseconds: DWG_MS } : {}),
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
