import { describe, expect, it } from "vitest";

import { createFakeVoiceProvider } from "@arquiagent/ai-adapter";

import { createMemoryLedger } from "../lib/costs/ledger";
import { handleTranscribe } from "../lib/transcribe";

const audioRequest = (query = "?org_id=org-1&project_id=proj-1", type = "audio/webm") =>
  new Request(`http://localhost/api/transcribe${query}`, {
    method: "POST",
    headers: { "content-type": type },
    body: new Uint8Array([1, 2, 3]),
  });

describe("POST /api/transcribe", () => {
  it("sin proveedor de voz responde 503 controlado", async () => {
    const response = await handleTranscribe(audioRequest(), {
      voice: null,
      ledger: createMemoryLedger(),
      usdPerMinute: 0.01,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "STT_NOT_CONFIGURED" } });
  });

  it("rechaza algo que no es audio", async () => {
    const response = await handleTranscribe(audioRequest("?org_id=o&project_id=p", "text/plain"), {
      voice: createFakeVoiceProvider("hola"),
      ledger: createMemoryLedger(),
      usdPerMinute: 0.01,
    });
    expect(response.status).toBe(415);
  });

  it("exige org_id y project_id para registrar el costo", async () => {
    const response = await handleTranscribe(audioRequest("?org_id=o"), {
      voice: createFakeVoiceProvider("hola"),
      ledger: createMemoryLedger(),
      usdPerMinute: 0.01,
    });
    expect(response.status).toBe(400);
  });

  it("transcribe, devuelve el texto y registra el costo en cost_ledger (fuente stt)", async () => {
    const ledger = createMemoryLedger();
    const response = await handleTranscribe(audioRequest(), {
      voice: createFakeVoiceProvider("bota esta pared", 90),
      ledger,
      usdPerMinute: 0.01,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "bota esta pared", duration_seconds: 90 });
    expect(ledger.rows).toHaveLength(1);
    expect(ledger.rows[0]).toMatchObject({
      source: "stt",
      org_id: "org-1",
      project_id: "proj-1",
      usd: 0.015,
    });
  });

  it("sin precio configurado el costo queda en 0 y se marca como pendiente", async () => {
    const ledger = createMemoryLedger();
    await handleTranscribe(audioRequest(), {
      voice: createFakeVoiceProvider("hola", 60),
      ledger,
      usdPerMinute: null,
    });
    expect(ledger.rows[0]).toMatchObject({ usd: 0, provider: "fake-voice(precio-pendiente)" });
  });
});
