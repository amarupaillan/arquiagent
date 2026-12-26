import "server-only";

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Views } from "./symbol";

/** Más que lo que se da a sí mismo el programa: esto es por si ya no puede cortarse solo. */
const TIMEOUT_MS = 75_000;
const KILL_MS = 3_000;
const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;

/** Los dibujos de CAD que pueden traer volumen. */
export type CadFormat = "dwg" | "dxf";
export const isCad = (format: string): format is CadFormat => format === "dwg" || format === "dxf";

/** `flat`: se leyó bien, y es un dibujo plano. */
export type CadFailure = "flat" | "too_heavy" | "damaged";
/**
 * `lost`: caras y sólidos que no se pudieron leer; el equipo se ve, pero incompleto. `unitless`: no dice
 * en qué unidad está, o la que dice no puede ser, y se leyó en milímetros.
 */
export type CadParts = { parts: Uint8Array; lost: number; unitless: boolean } | { why: CadFailure };

/**
 * Saca de un DWG o un DXF lo que tiene volumen, listo para pasarlo a GLB. El archivo viene de afuera: se lee en
 * otro programa, sin las claves del servidor. Falla si ese programa no está.
 */
export async function readCad(
  bytes: Uint8Array,
  format: CadFormat,
  python?: string,
): Promise<CadParts> {
  const answer = await askCad(bytes, format, {}, python);
  if ("why" in answer) return answer;
  return { parts: new Uint8Array(answer.out), ...factsIn(answer.out) };
}

async function askCad(
  bytes: Uint8Array,
  format: CadFormat,
  extra: object,
  python = process.env.CAD_PYTHON ||
    resolve(/* turbopackIgnore: true */ process.cwd(), "../../.venv/bin/python"),
): Promise<{ out: Buffer } | { why: CadFailure }> {
  const folder = await mkdtemp(join(tmpdir(), "arquiagent-equipo-"));
  try {
    const path = join(folder, `equipo.${format}`);
    await writeFile(path, bytes, { mode: 0o600 });
    const { code, out, isTooBig } = await run(python, JSON.stringify({ path, ...extra }));
    if (isTooBig) return { why: "too_heavy" };
    if (code === 0) return { out };
    if (code === 2) return { why: reasonOf(out) };
    throw new Error(`cad_worker.equipment: código ${code}`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Saca de un DWG o un DXF plano sus vistas. Mismos cuidados que `readCad`. */
export async function readViews(
  bytes: Uint8Array,
  format: CadFormat,
  python?: string,
): Promise<Views | { why: CadFailure }> {
  const answer = await askCad(bytes, format, { views: true }, python);
  if ("why" in answer) return answer;
  return Views.parse(JSON.parse(answer.out.toString("utf8")));
}

/** Va al final de la respuesta, que puede pesar 50 MB: no se lee entera para esto. */
function factsIn(out: Buffer): { lost: number; unitless: boolean } {
  const end = out.subarray(-300).toString("utf8");
  const lost = [...end.matchAll(/"lost(?:Solids|Faces)": ?(\d+)/g)].reduce(
    (sum, [, count]) => sum + Number(count),
    0,
  );
  return { lost, unitless: /"unitless": ?true/.test(end) };
}

function reasonOf(out: Buffer): CadFailure {
  try {
    const { why } = JSON.parse(out.toString("utf8")) as { why?: unknown };
    return why === "flat" || why === "too_heavy" ? why : "damaged";
  } catch {
    return "damaged";
  }
}

function run(
  python: string,
  request: string,
): Promise<{ code: number | null; out: Buffer; isTooBig: boolean }> {
  return new Promise((done, fail) => {
    const child = spawn(python, ["-I", "-m", "cad_worker.equipment"], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production" },
      stdio: ["pipe", "pipe", "ignore"],
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let killer: NodeJS.Timeout | undefined;
    const stop = (): void => {
      // SIGTERM le deja cortar al proceso que lee el archivo; con SIGKILL ese quedaría solo.
      child.kill("SIGTERM");
      killer ??= setTimeout(() => child.kill("SIGKILL"), KILL_MS);
    };
    const timer = setTimeout(stop, TIMEOUT_MS);
    const settle = (): void => {
      clearTimeout(timer);
      clearTimeout(killer);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) stop();
      else chunks.push(chunk);
    });
    child.on("error", (error) => {
      settle();
      fail(error);
    });
    // Si muere antes de leer el pedido, lo que importa es cómo terminó.
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      settle();
      done({ code, out: Buffer.concat(chunks), isTooBig: size > MAX_OUTPUT_BYTES });
    });
    child.stdin.end(request);
  });
}
