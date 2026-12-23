import { describe, expect, it } from "vitest";

import {
  createAnthropicProvider,
  type AnthropicMessagesClient,
} from "../src/providers/anthropic.ts";
import { createFakeAiProvider } from "../src/providers/fake.ts";
import { createDeepgramVoiceProvider, createFakeVoiceProvider } from "../src/voice/deepgram.ts";
import { AiError, type ObjectRequest } from "../src/types.ts";

const request: ObjectRequest = {
  model: "claude-haiku-5-5",
  system: "sistema",
  prompt: "interpreta",
  image: { mediaType: "image/png", base64: "AAAA" },
  schema: { type: "object", properties: {} },
  toolName: "propose",
  maxTokens: 512,
};

describe("createAnthropicProvider (cliente inyectado, sin red)", () => {
  it("arma la petición con sus imágenes, herramienta forzada y devuelve la salida y el uso", async () => {
    let seen: Record<string, unknown> = {};
    const client: AnthropicMessagesClient = {
      messages: {
        create: async (params) => {
          seen = params;
          return {
            model: "claude-haiku-5-5",
            stop_reason: "tool_use",
            content: [{ type: "tool_use", name: "propose", input: { ops: [] } }],
            usage: { input_tokens: 900, output_tokens: 40 },
          };
        },
      },
    };
    const provider = createAnthropicProvider({ client });
    const response = await provider.generateObject({
      ...request,
      images: [{ mediaType: "image/jpeg", base64: "BBBB" }],
    });
    expect(response.output).toEqual({ ops: [] });
    expect(response.usage).toEqual({ inputTokens: 900, outputTokens: 40 });
    expect(seen.tool_choice).toEqual({ type: "tool", name: "propose" });
    expect(seen.tools).toEqual([
      expect.objectContaining({ name: "propose", input_schema: request.schema }),
    ]);
    const content = (seen.messages as Array<{ content: Array<{ type: string }> }>)[0]!.content;
    expect(content.map((block) => block.type)).toEqual(["image", "image", "text"]);
  });

  it("sin clave y sin cliente responde NOT_CONFIGURED sin llamar a nada", async () => {
    const provider = createAnthropicProvider({});
    await expect(provider.generateObject(request)).rejects.toMatchObject({
      code: "NOT_CONFIGURED",
    });
  });

  it("un error del SDK se convierte en UPSTREAM sin filtrar su mensaje", async () => {
    const client: AnthropicMessagesClient = {
      messages: {
        create: async () => {
          throw new Error("clave sk-secreto rechazada");
        },
      },
    };
    const provider = createAnthropicProvider({ client });
    const error = await provider.generateObject(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).code).toBe("UPSTREAM");
    expect((error as AiError).message).not.toContain("sk-secreto");
  });

  it("sin tool_use, BAD_OUTPUT conserva los tokens reales de la llamada", async () => {
    const client: AnthropicMessagesClient = {
      messages: {
        create: async () => ({
          model: "claude-haiku-5-5",
          stop_reason: "end_turn",
          content: [{ type: "text" }],
          usage: { input_tokens: 700, output_tokens: 33 },
        }),
      },
    };
    const error = await createAnthropicProvider({ client })
      .generateObject(request)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).code).toBe("BAD_OUTPUT");
    expect((error as AiError).usage).toEqual({ inputTokens: 700, outputTokens: 33 });
  });

  it("Deepgram pide mip_opt_out=true (retención cero)", async () => {
    let url = "";
    const provider = createDeepgramVoiceProvider({
      apiKey: "dg",
      fetchImpl: async (u) => {
        url = u;
        return new Response(
          JSON.stringify({ results: { channels: [{ alternatives: [{ transcript: "x" }] }] } }),
        );
      },
    });
    await provider.transcribe({
      audio: new Uint8Array([1]),
      mimeType: "audio/webm",
      language: "es",
    });
    expect(url).toContain("mip_opt_out=true");
  });

  it("sin bloque tool_use esperado responde BAD_OUTPUT", async () => {
    const client: AnthropicMessagesClient = {
      messages: {
        create: async () => ({
          model: "m",
          stop_reason: "end_turn",
          content: [{ type: "text" }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      },
    };
    await expect(createAnthropicProvider({ client }).generateObject(request)).rejects.toMatchObject(
      { code: "BAD_OUTPUT" },
    );
  });
});

describe("createFakeAiProvider", () => {
  it("devuelve las respuestas en orden y falla cuando se agotan", async () => {
    const provider = createFakeAiProvider({ replies: [{ output: 1 }, { output: 2 }] });
    expect((await provider.generateObject(request)).output).toBe(1);
    expect((await provider.generateObject(request)).output).toBe(2);
    await expect(provider.generateObject(request)).rejects.toMatchObject({ code: "UPSTREAM" });
    expect(provider.calls).toHaveLength(3);
  });
});

describe("voz a texto", () => {
  it("Deepgram sin clave responde NOT_CONFIGURED y no hace petición", async () => {
    let called = false;
    const provider = createDeepgramVoiceProvider({
      fetchImpl: async () => {
        called = true;
        return new Response("{}");
      },
    });
    await expect(
      provider.transcribe({ audio: new Uint8Array([1]), mimeType: "audio/webm", language: "es" }),
    ).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    expect(called).toBe(false);
  });

  it("Deepgram extrae la transcripción y la duración (fetch inyectado)", async () => {
    const provider = createDeepgramVoiceProvider({
      apiKey: "dg-test",
      fetchImpl: async (url, init) => {
        expect(url).toContain("language=es");
        expect((init.headers as Record<string, string>).Authorization).toBe("Token dg-test");
        return new Response(
          JSON.stringify({
            metadata: { duration: 2.5 },
            results: { channels: [{ alternatives: [{ transcript: " bota esta pared " }] }] },
          }),
          { status: 200 },
        );
      },
    });
    const result = await provider.transcribe({
      audio: new Uint8Array([1, 2]),
      mimeType: "audio/webm",
      language: "es",
    });
    expect(result).toEqual({ text: "bota esta pared", durationSeconds: 2.5, model: "nova-3" });
  });

  it("un estado HTTP de error se convierte en UPSTREAM", async () => {
    const provider = createDeepgramVoiceProvider({
      apiKey: "dg-test",
      fetchImpl: async () => new Response("denegado", { status: 401 }),
    });
    await expect(
      provider.transcribe({ audio: new Uint8Array([1]), mimeType: "audio/webm", language: "es" }),
    ).rejects.toMatchObject({ code: "UPSTREAM" });
  });

  it("el proveedor simulado de voz devuelve el texto fijo", async () => {
    const result = await createFakeVoiceProvider("hola", 1).transcribe({
      audio: new Uint8Array(),
      mimeType: "audio/webm",
      language: "es",
    });
    expect(result.text).toBe("hola");
  });
});
