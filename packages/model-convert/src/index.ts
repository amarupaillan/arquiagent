import { spawn } from "node:child_process";
import { join } from "node:path";

import { type Failure, FORMATS, type Format, LIMITS, saysUnits, type Size } from "./limits.ts";

export { FORMATS, type Failure, type Format, LIMITS, saysUnits, type Size };

export type Converted = { glb: Uint8Array } | { why: Failure };

const REASONS: readonly Failure[] = [
  ...(["too_heavy", "too_slow", "out_of_memory", "damaged", "empty", "apart"] as const),
];

export const isConvertible = (format: string): format is Format =>
  (FORMATS as readonly string[]).includes(format);

export interface ConvertOptions {
  /** Size of the product, if known. */
  readonly like?: Size | undefined;
  readonly milliseconds?: number;
  readonly megabytes?: number;
  /** Where the program is. The web app moves the code when it is built and has to say it. */
  readonly program?: string;
}

/**
 * Turns a file of a manufacturer into a GLB. It comes from outside and nobody reviewed it, so it is
 * read in another process: without the keys of the server, and with a limit of time and memory.
 */
export function convertModel(
  bytes: Uint8Array,
  format: Format,
  {
    like,
    milliseconds = LIMITS.milliseconds,
    megabytes = LIMITS.megabytes,
    program = join(/* turbopackIgnore: true */ import.meta.dirname, "main.ts"),
  }: ConvertOptions = {},
): Promise<Converted> {
  if (bytes.byteLength > LIMITS.inputBytes) return Promise.resolve({ why: "too_big" });
  return new Promise((done, broken) => {
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        program,
        JSON.stringify({ format, like, megabytes, milliseconds }),
      ],
      { env: { LANG: "C.UTF-8", NODE_ENV: "production" }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const chunks: Buffer[] = [];
    let size = 0;
    let said = "";
    let stopped: Failure | undefined;
    const stop = (why: Failure): void => {
      stopped ??= why;
      child.kill("SIGKILL");
    };
    // It also stops itself. This is for when it no longer can.
    const timer = setTimeout(() => stop("too_slow"), milliseconds + 1000);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > LIMITS.outputBytes) stop("too_heavy");
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => (said = (said + chunk.toString()).slice(-500)));
    child.on("error", (error) => {
      clearTimeout(timer);
      broken(error);
    });
    // If it dies before reading everything, what matters is how it ended.
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      clearTimeout(timer);
      const why = stopped ?? REASONS.find((reason) => reason === said);
      if (code === 0 && !stopped && size > 0) done({ glb: new Uint8Array(Buffer.concat(chunks)) });
      else if (why) done({ why });
      // Not an answer about the file: the program itself is missing or broken.
      else broken(new Error(`model-convert: code ${code}. ${said.trim()}`));
    });
    child.stdin.end(bytes);
  });
}
