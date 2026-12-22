import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { EngineError, ScriptRejected } from "./errors.ts";

/** Where the pinned version (0.4.6) already is on the Macs that ran the S4 trial. */
const KNOWN_PLACES = [
  join(homedir(), ".cargo/git/checkouts/sculta-2da862bdadb2fd05/739a894/bin/sculta.mjs"),
];

/** Sculta is GPL-3: it is only ever run as a separate program, never imported. */
export function locateSculta(
  env: Readonly<Record<string, string | undefined>> = process.env,
  places: readonly string[] = KNOWN_PLACES,
): string {
  const chosen = env["SCULTA_BIN"];
  if (chosen) {
    if (existsSync(chosen)) return chosen;
    throw new EngineError(
      "No se encontró el motor 3D (Sculta) donde indica SCULTA_BIN. Corrija esa ruta.",
    );
  }
  const found = places.find((p) => existsSync(p));
  if (found) return found;
  throw new EngineError(
    "No se encontró el motor 3D (Sculta) en este computador. Indique dónde está con SCULTA_BIN.",
  );
}

export interface RunOptions {
  readonly bin?: string;
  /** File to ask for; its extension chooses the format. A .png is the preview. */
  readonly out: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly tempRoot?: string;
}

/** Evaluates one script in a private folder, which is always deleted, and gives the file back. */
export async function runSculta(script: string, options: RunOptions): Promise<{ out: Uint8Array }> {
  const bin = options.bin ?? locateSculta();
  const dir = await mkdtemp(join(options.tempRoot ?? tmpdir(), "arquiagent-3d-"));
  try {
    const input = join(dir, "scene.sculta");
    const out = join(dir, options.out);
    await writeFile(input, script, { mode: 0o600 });
    const args = ["eval", "--strict", "--scene", "--unit", "mm", "--pivot", "origin", "--json"];
    args.push(options.out.endsWith(".png") ? "--render" : "--out", out, input);
    const isScript = /\.[cm]?js$/.test(bin);
    const { code, stdout } = await launch(
      isScript ? process.execPath : bin,
      isScript ? [bin, ...args] : args,
      dir,
      options.timeoutMs ?? 60_000,
      options.maxOutputBytes ?? 64_000_000,
    );
    if (code !== 0) {
      const refusal = refusalOf(stdout);
      if (refusal !== undefined)
        throw new ScriptRejected(`El motor 3D rechazó el modelo: ${refusal}`);
      throw new EngineError(
        `El motor 3D (Sculta) falló y no dijo por qué (código ${code ?? "?"}).`,
      );
    }
    try {
      return { out: await readFile(out) };
    } catch {
      throw new EngineError("El motor 3D (Sculta) dijo que terminó, pero no escribió el archivo.");
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Sculta says why on stdout: {"ok": false, "error": "…"}. */
function refusalOf(stdout: string): string | undefined {
  try {
    const said = JSON.parse(stdout) as { ok?: unknown; error?: unknown } | null;
    if (said?.ok === false) return String(said.error ?? "sin detalle").slice(0, 500);
  } catch {
    // Not its usual answer: the program itself broke.
  }
  return undefined;
}

function launch(
  command: string,
  args: readonly string[],
  dir: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: dir,
      env: { HOME: dir, TMPDIR: dir, LANG: "C.UTF-8" },
      stdio: ["ignore", "pipe", "pipe"],
      // Its own group, so that stopping it stops whatever it started.
      detached: true,
    });
    const chunks: Buffer[] = [];
    let bytes = 0;
    let stopped: EngineError | undefined;
    const stop = (why: string) => {
      stopped ??= new EngineError(why);
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(
      () =>
        stop(
          `El motor 3D (Sculta) tardó más de ${Math.round(timeoutMs / 100) / 10} s y se detuvo.`,
        ),
      timeoutMs,
    );
    const take = (chunk: Buffer, keep: boolean) => {
      bytes += chunk.length;
      if (bytes > maxBytes) stop("El motor 3D (Sculta) respondió demasiado texto y se detuvo.");
      else if (keep) chunks.push(chunk);
    };
    child.stdout.on("data", (chunk: Buffer) => take(chunk, true));
    child.stderr.on("data", (chunk: Buffer) => take(chunk, false));
    child.on("error", () => {
      clearTimeout(timer);
      reject(new EngineError("No se pudo abrir el motor 3D (Sculta)."));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (stopped) reject(stopped);
      else resolve({ code, stdout: Buffer.concat(chunks).toString("utf8") });
    });
  });
}
