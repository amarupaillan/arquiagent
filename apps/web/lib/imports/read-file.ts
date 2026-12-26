import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { PlanError } from "../plans/errors";
import { CodeList } from "./code-names";
import { Converted, Crops, Reading, type ReadRequest, Refused } from "./contract";
import type { CropOrder } from "./crop-plan";
import type { CadKind } from "./file-kind";
import { follow } from "./follow";
import { ReaderEvent } from "./progress";

const TIMEOUT_MS = 130_000;
const KILL_MS = 5_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

type Env = Readonly<Record<string, string | undefined>>;
interface Limits {
  timeoutMs?: number;
  maxBytes?: number;
}

const failed = (): PlanError =>
  new PlanError(
    502,
    "READ_FAILED",
    "El lector se detuvo antes de terminar con ese archivo. Vuelva a intentarlo. Si pasa otra vez, guárdelo como PDF en su CAD y suba ese.",
  );

type Options = {
  env?: Env;
  signal?: AbortSignal;
  /** Se llama con cada avance del lector mientras todavía está leyendo. */
  onProgress?: (event: ReaderEvent) => void;
} & Limits;

/**
 * Lee un plano de CAD con el lector de Python, en un proceso aparte. El archivo se escribe en una carpeta
 * propia que se borra siempre, también si el lector falla o la persona se va.
 */
export async function readCadFile(
  bytes: Uint8Array,
  kind: CadKind,
  request: ReadRequest,
  options: Options = {},
): Promise<Reading> {
  const reading = Reading.safeParse(await ask(bytes, kind, request, options));
  if (reading.success && reading.data.kind === kind) return reading.data;
  // Solo el lugar del error: el contenido es del cliente.
  const where = reading.success ? "kind" : reading.error.issues[0]?.path.join(".");
  console.error(JSON.stringify({ event: "plan_import_bad_reply", where }));
  throw failed();
}

/** Pasa a JPEG una foto que el navegador no sabe abrir (HEIC o TIFF). */
export async function photoToJpeg(bytes: Uint8Array, options: Options = {}): Promise<Buffer> {
  const converted = Converted.safeParse(await ask(bytes, "photo", {}, options));
  if (!converted.success) throw failed();
  return Buffer.from(converted.data.jpeg, "base64");
}

/** Lee el listado de códigos de equipos: un PDF con texto, un Excel o un CSV. */
export async function readCodeFile(
  bytes: Uint8Array,
  as: "pdf" | "xlsx" | "csv",
  options: Options = {},
): Promise<CodeList> {
  const list = CodeList.safeParse(await ask(bytes, "codes", { as }, options));
  if (!list.success) throw failed();
  return list.data;
}

/** Dibuja los recortes de un plano ya leído. Devuelve un PNG en base64 por recorte. */
export async function drawCrops(
  order: CropOrder,
  options: Options = {},
): Promise<Map<string, string>> {
  const bytes = new TextEncoder().encode(JSON.stringify(order));
  const drawn = Crops.safeParse(await ask(bytes, "crops", {}, options));
  if (!drawn.success) throw failed();
  return new Map(drawn.data.crops.map(({ id, png }) => [id, png]));
}

async function ask(
  bytes: Uint8Array,
  kind: CadKind | "photo" | "codes" | "crops",
  request: object,
  { env = process.env, signal, onProgress, ...limits }: Options,
): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), "arquiagent-plano-"));
  try {
    const path = join(folder, `plano.${kind}`);
    await writeFile(path, bytes, { mode: 0o600 });
    const log = onProgress ? join(folder, "avance.ndjson") : undefined;
    const watch = log && follow(log, (line) => tellProgress(line, onProgress));
    const { code, out } = await run(
      JSON.stringify({ path, kind, ...request, progress_path: log }),
      env,
      limits,
      signal,
    ).finally(() => watch && watch.stop());
    if (code === 2) {
      const refused = Refused.safeParse(parse(out));
      if (!refused.success) throw failed();
      throw new PlanError(422, "CANNOT_READ", refused.data.error);
    }
    if (code !== 0) throw failed();
    return parse(out);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Un aviso que no calza se salta: la lectura completa llega igual al final. */
function tellProgress(line: string, onProgress: Options["onProgress"]): void {
  const event = ReaderEvent.safeParse(parse(line));
  if (event.success) onProgress?.(event.data);
}

function parse(out: string): unknown {
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function run(
  payload: string,
  env: Env,
  { timeoutMs = TIMEOUT_MS, maxBytes = MAX_OUTPUT_BYTES }: Limits,
  signal: AbortSignal | undefined,
): Promise<{ code: number | null; out: string }> {
  const python = env.CAD_PYTHON || resolve(process.cwd(), "../../.venv/bin/python");
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(gone());
    const child = spawn(python, ["-I", "-m", "cad_worker.plan_import"], {
      env: { PATH: env.PATH, HOME: env.HOME, MPLBACKEND: "Agg", NODE_ENV: "production" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let complaint = "";
    let stopped: PlanError | null = null;
    let killer: NodeJS.Timeout | undefined;
    const stop = (why: PlanError): void => {
      if (stopped !== null) return;
      stopped = why;
      // SIGTERM le deja cortar al proceso que analiza el archivo; con SIGKILL ese quedaría solo.
      child.kill("SIGTERM");
      killer = setTimeout(() => child.kill("SIGKILL"), KILL_MS);
    };
    const leave = (): void => stop(gone());
    signal?.addEventListener("abort", leave, { once: true });
    const timer = setTimeout(
      () =>
        stop(
          new PlanError(
            504,
            "TOO_SLOW",
            "El plano demoró demasiado en leerse. Pruebe leyendo solo una parte.",
          ),
        ),
      timeoutMs,
    );
    const settle = (): void => {
      clearTimeout(timer);
      clearTimeout(killer);
      signal?.removeEventListener("abort", leave);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
      else
        stop(
          new PlanError(
            422,
            "TOO_MUCH",
            "El plano tiene demasiado dibujo. Pruebe leyendo solo una parte.",
          ),
        );
    });
    child.stderr.on("data", (chunk: Buffer) => {
      complaint = (complaint + chunk.toString("utf8")).slice(-500);
    });
    child.on("error", (error) => {
      settle();
      console.error(JSON.stringify({ event: "plan_import_not_started", name: error.name }));
      fail(failed());
    });
    // Si el proceso muere antes de leer todo, el error que importa es su código de salida.
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      settle();
      if (stopped) return fail(stopped);
      if (code !== 0 && code !== 2) {
        console.error(JSON.stringify({ event: "plan_import_failed", code, reason: complaint }));
      }
      done({ code, out: Buffer.concat(chunks).toString("utf8") });
    });
    child.stdin.end(payload);
  });
}

/** La persona cerró la página o eligió otro archivo: nadie va a leer esta respuesta. */
const gone = (): PlanError => new PlanError(499, "GONE", "Se canceló la lectura.");
