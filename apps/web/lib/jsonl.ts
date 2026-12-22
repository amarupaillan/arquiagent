import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Registros en archivos: un JSON por línea, solo se agrega. Es para el computador de la oficina, con
 * un solo proceso escribiendo. Solo los lee su dueño.
 */
const PRIVATE_FILE = 0o600;
const PRIVATE_FOLDER = 0o700;

/** Parte con un salto: si la escritura anterior quedó a medias, no se lleva también a esta. */
export async function appendJsonLine(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: PRIVATE_FOLDER });
  await appendFile(file, `\n${JSON.stringify(value)}\n`, { mode: PRIVATE_FILE });
}

/** Lo que hay en el archivo. Una línea que no se entiende se salta y se cuenta. */
export async function readJsonLines(file: string): Promise<{ values: unknown[]; broken: number }> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const values: unknown[] = [];
  let broken = 0;
  for (const line of text.split("\n")) {
    if (line === "") continue;
    try {
      values.push(JSON.parse(line));
    } catch {
      broken += 1;
    }
  }
  return { values, broken };
}

/** Deja solo estos valores. Se escribe aparte y se cambia de una vez: nunca queda a medias. */
export async function rewriteJsonLines(file: string, values: readonly unknown[]): Promise<void> {
  const next = `${file}.next`;
  await writeFile(next, values.map((value) => `${JSON.stringify(value)}\n`).join(""), {
    mode: PRIVATE_FILE,
  });
  await rename(next, file);
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** El nombre del archivo sale del id de la organización: si no es un UUID, no se toca el disco. */
export function orgFileName(orgId: string): string {
  if (!UUID.test(orgId)) throw new Error("Organización inválida.");
  return `${orgId.toLowerCase()}.jsonl`;
}
