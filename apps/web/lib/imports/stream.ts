import "server-only";

import { PlanError } from "../plans/errors";
import { UNEXPECTED_FILE } from "../unexpected";
import type { Reading } from "./contract";
import { NDJSON, type ReaderEvent, type StreamEvent } from "./progress";

const BEAT_MS = 15_000;

type Work = (onProgress: (event: ReaderEvent) => void, signal: AbortSignal) => Promise<Reading>;

/**
 * Contesta de inmediato y va contando el avance, una línea por aviso. El código HTTP ya salió cuando
 * algo falla, así que el error va en una línea. Los latidos evitan que Safari corte al minuto.
 */
export function progressResponse(work: Work, asked: AbortSignal, beatMs = BEAT_MS): Response {
  const left = new AbortController();
  const signal = AbortSignal.any([asked, left.signal]);
  const encoder = new TextEncoder();
  let beat: ReturnType<typeof setInterval> | undefined;
  let open = true;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent): void => {
        try {
          if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      send({ t: "beat" });
      beat = setInterval(() => send({ t: "beat" }), beatMs);
      try {
        send({ t: "done", reading: await work(send, signal) });
      } catch (error) {
        if (!(error instanceof PlanError)) {
          console.error(
            JSON.stringify({ event: "plan_import_stream_failed", name: (error as Error).name }),
          );
        }
        send({
          t: "error",
          error:
            error instanceof PlanError
              ? { code: error.code, message: error.message }
              : { code: "UNEXPECTED", message: UNEXPECTED_FILE },
        });
      }
      clearInterval(beat);
      if (open) controller.close();
    },
    cancel() {
      open = false;
      clearInterval(beat);
      left.abort();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": NDJSON, "Cache-Control": "no-store, no-transform" },
  });
}
