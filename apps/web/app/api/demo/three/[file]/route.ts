import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { demoMode } from "../../../../../lib/demo/flag";

/** Lo único que se entrega de esa carpeta. */
const FILES = ["three.module.js", "three.core.js"];

/**
 * three.js para la demostración. Todavía no es dependencia de la app, así que se lee de la carpeta
 * que diga `ARQUIAGENT_THREE_DIR`. Fuera de la demostración no existe.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await params;
  const folder = process.env.ARQUIAGENT_THREE_DIR;
  if (!demoMode() || !folder || !FILES.includes(file)) return new Response(null, { status: 404 });
  try {
    const code = await readFile(join(folder, file), "utf8");
    return new Response(code, { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
