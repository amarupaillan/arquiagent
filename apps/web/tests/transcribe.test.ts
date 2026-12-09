import { describe, expect, it } from "vitest";

import { createFakeVoiceProvider, type VoiceProvider } from "@arquiagent/ai-adapter";

import { createMemoryLedger, type CostLedgerWriter } from "../lib/costs/ledger";
import { MAX_AUDIO_BYTES, handleTranscribe } from "../lib/transcribe";
import { allowAuth, UUID } from "./interpret/helpers";

const allowed = allowAuth("org-sesion");

const audioRequest = (
  query = "?project_id=00000000-0000-4000-8000-000000000001",
  type = "audio/webm",
) =>
  new Request(`http://localhost/api/transcribe${query}`, {
    method: "POST",
    headers: { "content-type": type },
    body: new Uint8Array([1, 2, 3]),
  });

/** Cuerpo chunked (sin Content-Length) de `total` bytes servido por trozos. */
function chunkedRequest(total: number, chunk = 1024 * 1024): Request {
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) {
        controller.close();
        return;
      }
      const size = Math.min(chunk, total - sent);
      sent += size;
      controller.enqueue(new Uint8Array(size));
    },
  });
  return new Request(
    "http://localhost/api/transcribe?project_id=00000000-0000-4000-8000-000000000001",
    {
      method: "POST",
      headers: { "content-type": "audio/webm" },
      body: stream,
      duplex: "half",
    } as RequestInit,
  );
}

/** Voz de prueba que cuenta las llamadas a transcribe. */
function countingVoice(): VoiceProvider & { calls: () => number } {
  let count = 0;
  return {
    name: "counting-voice",
    calls: () => count,
    transcribe: async () => {
      count += 1;
      return { text: "hola", durationSeconds: 1, model: "counting" };
    },
  };
}

const failingLedger = (): CostLedgerWriter => ({
  insert: async () => {
    throw new Error("base caída");
  },
});

const deps = (overrides: Partial<Parameters<typeof handleTranscribe>[1]> = {}) => ({
  auth: allowed,
  voice: createFakeVoiceProvider("hola", 60) as VoiceProvider | null,
  ledger: createMemoryLedger(),
  usdPerMinute: 0.01,
  ...overrides,
});

describe("POST /api/transcribe", () => {
  it("regla: sin control de acceso responde 503 y no transcribe", async () => {
    const voice = countingVoice();
    const response = await handleTranscribe(audioRequest(), deps({ auth: null, voice }));
    expect(response.status).toBe(503);
    expect(voice.calls()).toBe(0);
    expect(await response.json()).toMatchObject({ error: { code: "AUTH_NOT_CONFIGURED" } });
  });

  it("regla: sin sesión responde 401", async () => {
    const response = await handleTranscribe(
      audioRequest(),
      deps({ auth: { authorize: async () => ({ ok: false, reason: "unauthenticated" }) } }),
    );
    expect(response.status).toBe(401);
  });

  it("sin proveedor de voz responde 503 controlado", async () => {
    const response = await handleTranscribe(audioRequest(), deps({ voice: null }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "STT_NOT_CONFIGURED" } });
  });

  it("rechaza algo que no es audio", async () => {
    const response = await handleTranscribe(
      audioRequest("?project_id=00000000-0000-4000-8000-000000000001", "text/plain"),
      deps(),
    );
    expect(response.status).toBe(415);
  });

  it("exige project_id", async () => {
    const response = await handleTranscribe(
      new Request("http://x/api/transcribe", {
        method: "POST",
        headers: { "content-type": "audio/webm" },
        body: new Uint8Array([1]),
      }),
      deps(),
    );
    expect(response.status).toBe(400);
  });

  it("regla: un cuerpo chunked que supera el tope responde 413 aunque no traiga Content-Length", async () => {
    const response = await handleTranscribe(chunkedRequest(MAX_AUDIO_BYTES + 1), deps());
    expect(response.status).toBe(413);
  });

  it("un cuerpo chunked dentro del tope sí se transcribe", async () => {
    const response = await handleTranscribe(chunkedRequest(2 * 1024 * 1024), deps());
    expect(response.status).toBe(200);
  });

  it("transcribe, devuelve el texto y registra el costo con la organización de la sesión (fuente stt)", async () => {
    const ledger = createMemoryLedger();
    const response = await handleTranscribe(audioRequest(), deps({ ledger }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "hola", duration_seconds: 60 });
    expect(ledger.rows[0]).toMatchObject({
      source: "stt",
      org_id: "org-sesion",
      project_id: "00000000-0000-4000-8000-000000000001",
      usd: 0.01,
    });
  });

  it("sin precio configurado el costo queda en 0 y se marca como pendiente", async () => {
    const ledger = createMemoryLedger();
    await handleTranscribe(audioRequest(), deps({ ledger, usdPerMinute: null }));
    expect(ledger.rows[0]).toMatchObject({ usd: 0, provider: "fake-voice(precio-pendiente)" });
  });

  it("regla: si el libro de costos falla tras transcribir, responde COST_LEDGER_FAILED y no STT_UNAVAILABLE", async () => {
    const response = await handleTranscribe(audioRequest(), deps({ ledger: failingLedger() }));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("COST_LEDGER_FAILED");
    expect(body.error.message).toMatch(/no reintentes/i);
  });
});

describe("transcribe: proyecto por header, idioma acotado y log sin audio", () => {
  it("x-project-id en header funciona igual que la query", async () => {
    const response = await handleTranscribe(
      new Request("http://localhost/api/transcribe", {
        method: "POST",
        headers: { "content-type": "audio/webm", "x-project-id": UUID },
        body: new Uint8Array([1, 2]),
      }),
      deps(),
    );
    expect(response.status).toBe(200);
  });

  it("language demasiado largo → 400 sin llamar a la voz", async () => {
    const voice = countingVoice();
    const response = await handleTranscribe(
      audioRequest(`?project_id=${UUID}&language=${"x".repeat(200)}`),
      deps({ voice }),
    );
    expect(response.status).toBe(400);
    expect(voice.calls()).toBe(0);
  });

  it("costo perdido en STT: se emite log con usd y sin audio ni transcripción", async () => {
    const events: Array<Record<string, unknown>> = [];
    const failing: CostLedgerWriter = {
      insert: async () => {
        throw new Error("base caída");
      },
    };
    const response = await handleTranscribe(
      audioRequest(),
      deps({
        ledger: failing,
        voice: createFakeVoiceProvider("transcripcion-privada-xyz", 120),
        logger: (event) => void events.push({ ...event }),
      }),
    );
    expect(response.status).toBe(500);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "COST_LEDGER_FAILED",
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "cost_ledger_failed",
      purpose: "voice",
      usd: 0.02,
      original_code: null,
    });
    expect(JSON.stringify(events[0])).not.toContain("transcripcion-privada-xyz");
  });
});
