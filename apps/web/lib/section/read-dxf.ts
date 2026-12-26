import { spawn } from "node:child_process";
import { resolve } from "node:path";

import { z } from "zod";

import { PlanError } from "../plans/errors.ts";
import type { SectionReading } from "./proposal.ts";

export const MAX_SECTION_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 256 * 1024;

const Reply = z.object({
  heights: z
    .array(
      z.object({
        at: z.enum(["left", "middle", "right"]),
        mm: z.number().int(),
        cota: z.string().max(40),
        drawn: z.number(),
      }),
    )
    .max(200),
  lines: z.array(z.tuple([z.number(), z.number()])).max(500),
  curved: z.boolean(),
  unreadable: z.array(z.string().max(40)).max(200),
});
const Refused = z.object({ error: z.string().max(300) });

/** Lee las cotas de un corte en DXF, en un proceso de Python aparte (`cad_worker.section_read`). */
export function readSectionDxf(
  bytes: Uint8Array,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SectionReading> {
  const failed = new PlanError(502, "READ_FAILED", "No pude leer ese corte. Vuelva a intentarlo.");
  const python = env.CAD_PYTHON || resolve(process.cwd(), "../../.venv/bin/python");
  return new Promise((done, fail) => {
    const child = spawn(python, ["-I", "-m", "cad_worker.section_read"], {
      env: { PATH: env.PATH, HOME: env.HOME, NODE_ENV: "production" },
      stdio: ["pipe", "pipe", "ignore"],
      timeout: TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.on("error", () => fail(failed));
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      let out: unknown = null;
      try {
        out = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        // Sin respuesta legible: es el mismo fallo.
      }
      const read = Reply.safeParse(out);
      if (code === 0 && read.success) return done(read.data);
      const refused = Refused.safeParse(out);
      fail(
        code === 2 && refused.success
          ? new PlanError(422, "CANNOT_READ", refused.data.error)
          : failed,
      );
    });
    child.stdin.end(bytes);
  });
}
