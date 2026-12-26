import type { Reading } from "../../../lib/imports/contract";
import {
  lineSplitter,
  NDJSON,
  type ReaderEvent,
  type StreamEvent,
} from "../../../lib/imports/progress";
import { UNEXPECTED_FILE } from "../../../lib/unexpected";
import { type Reply, signedOut } from "../request";

const OFFLINE = "No hay conexión con el computador. Revise el wifi y vuelva a intentarlo.";
/** El servidor late cada 15 s: tres latidos perdidos y la red se cayó sin avisar. */
const SILENCE_MS = 50_000;

const failure = (message: string, code: string | null = null): Reply<Reading> => ({
  ok: false,
  code,
  message,
  data: {},
});

/** Pide que se lea un plano y avisa cada cosa que se va sabiendo. */
export async function readPlan(
  form: FormData,
  signal: AbortSignal,
  onProgress: (event: ReaderEvent) => void,
): Promise<Reply<Reading>> {
  const silent = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => silent.abort(), SILENCE_MS);
  };
  try {
    const response = await fetch("/api/planos/importar/leer", {
      method: "POST",
      body: form,
      headers: { Accept: NDJSON },
      signal: AbortSignal.any([signal, silent.signal]),
    });
    if (signedOut(response)) return failure("Su sesión venció.");
    // Lo que se rechaza antes de leer (archivo que no es, sin permiso) llega como cualquier error.
    if (!response.body || !response.headers.get("content-type")?.startsWith(NDJSON)) {
      const body = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      return failure(body?.error?.message ?? UNEXPECTED_FILE, body?.error?.code ?? null);
    }
    let reply: Reply<Reading> | null = null;
    const split = lineSplitter((line) => {
      const event = JSON.parse(line) as StreamEvent;
      if (!("t" in event)) onProgress(event);
      else if (event.t === "done") reply = { ok: true, data: event.reading };
      else if (event.t === "error") reply = failure(event.error.message, event.error.code);
    });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    heard();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heard();
      split(decoder.decode(value, { stream: true }));
    }
    // Se cortó antes de terminar.
    return reply ?? failure(OFFLINE);
  } catch {
    return failure(OFFLINE);
  } finally {
    clearTimeout(timer);
  }
}
