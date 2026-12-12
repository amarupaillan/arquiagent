import { execFile, type ExecFileException } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Ejecuta una CLI como subproceso SIN shell (execFile con lista de argumentos).
 * - Entorno mínimo: solo variables de sistema. Nunca se heredan claves de API ni tokens de la
 *   sesión de Claude Code o Codex que lanza la app.
 * - Directorio de trabajo temporal y vacío, borrado al terminar (después de leer `readFiles`).
 * - Tiempo máximo: al vencer, el proceso se mata con SIGKILL.
 * Nunca devuelve stderr ni los argumentos: el llamador decide qué mostrar.
 */
export const CLI_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "TMPDIR",
] as const;

export function cliEnv(
  source: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of CLI_ENV_ALLOWLIST) {
    const value = source[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

export interface CliRunInput {
  binary: string;
  /** Recibe el directorio temporal para poner en los argumentos rutas de archivos. */
  args: (workDir: string) => readonly string[];
  stdin: string;
  timeoutMs: number;
  source: Readonly<Record<string, string | undefined>>;
  /** Archivos a crear dentro del directorio temporal antes de lanzar (nombre → contenido). */
  files?: Readonly<Record<string, string | Buffer>>;
  /** Archivos a leer dentro del directorio temporal al terminar, antes de borrarlo. */
  readFiles?: readonly string[];
}

export interface CliRunResult {
  stdout: string;
  exitCode: number | null;
  timedOut: boolean;
  notFound: boolean;
  /** Contenido de `readFiles` (ausente si el archivo no se creó). */
  files: Record<string, string | undefined>;
  /** Directorio temporal usado por el proceso; ya fue borrado al devolver el resultado. */
  workDir: string;
}

export async function runCli(input: CliRunInput): Promise<CliRunResult> {
  const workDir = await mkdtemp(join(tmpdir(), "arquiagent-cli-w13b-"));
  try {
    for (const [name, content] of Object.entries(input.files ?? {})) {
      await writeFile(join(workDir, name), content);
    }
    const exec = await new Promise<Omit<CliRunResult, "files" | "workDir">>((resolve) => {
      const child = execFile(
        input.binary,
        [...input.args(workDir)],
        {
          cwd: workDir,
          // Solo la lista blanca; el cast existe porque los tipos de Next exigen NODE_ENV.
          env: cliEnv(input.source) as NodeJS.ProcessEnv,
          timeout: input.timeoutMs,
          killSignal: "SIGKILL",
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
          encoding: "utf8",
        },
        (error: ExecFileException | null, stdout: string) => {
          resolve({
            stdout: typeof stdout === "string" ? stdout : "",
            exitCode: error ? (typeof error.code === "number" ? error.code : null) : 0,
            timedOut: error ? (error as { killed?: boolean }).killed === true : false,
            notFound: error ? (error as NodeJS.ErrnoException).code === "ENOENT" : false,
          });
        },
      );
      child.stdin?.on("error", () => {
        // Un CLI que cierra stdin antes de tiempo no debe tumbar el proceso que lo llama.
      });
      child.stdin?.end(input.stdin);
    });

    const files: Record<string, string | undefined> = {};
    for (const name of input.readFiles ?? []) {
      files[name] = await readFile(join(workDir, name), "utf8").catch(() => undefined);
    }
    return { ...exec, files, workDir };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
