import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { PlanError } from "../plans/errors";
import { Reading, type ReadRequest, Refused } from "./contract";
import type { CadKind } from "./file-kind";

const TIMEOUT_MS = 130_000;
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
    "No pude leer ese archivo. Vuelva a intentarlo o guárdelo de nuevo en su CAD.",
  );

/**
 * Lee un PDF o DXF con el lector de Python, en un proceso aparte. El archivo se escribe en una carpeta
 * propia que se borra siempre, también si el lector falla o la persona se va.
 */
export async function readCadFile(
  bytes: Uint8Array,
  kind: CadKind,
  request: ReadRequest,
  { env = process.env, signal, ...limits }: { env?: Env; signal?: AbortSignal } & Limits = {},
): Promise<Reading> {
  const folder = await mkdtemp(join(tmpdir(), "arquiagent-plano-"));
  try {
    const path = join(folder, `plano.${kind}`);
    await writeFile(path, bytes, { mode: 0o600 });
    const { code, out } = await run(
      JSON.stringify({ path, kind, ...request }),
      env,
      limits,
      signal,
    );
    if (code === 2) {
      const refused = Refused.safeParse(parse(out));
      if (!refused.success) throw failed();
      throw new PlanError(422, "CANNOT_READ", refused.data.error);
    }
    if (code !== 0) throw failed();
    const reading = Reading.safeParse(parse(out));
    if (reading.success && reading.data.kind === kind) return reading.data;
    // Solo el lugar del error: el contenido es del cliente.
    const where = reading.success ? "kind" : reading.error.issues[0]?.path.join(".");
    console.error(JSON.stringify({ event: "plan_import_bad_reply", where }));
    throw failed();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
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
    const stop = (why: PlanError): void => {
      stopped ??= why;
      child.kill("SIGKILL");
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
