import { describe, expect, it } from "vitest";

import { buildServices } from "../lib/services";

describe("buildServices (variables de entorno)", () => {
  it("sin claves no configura IA ni voz", () => {
    const services = buildServices({});
    expect(services.interpret).toBeNull();
    expect(services.voice).toBeNull();
  });

  it("con ANTHROPIC_API_KEY configura la interpretación con los modelos de .env.example", () => {
    const services = buildServices({ ANTHROPIC_API_KEY: "clave-de-prueba" });
    expect(services.interpret?.models).toEqual({
      interpret: "claude-haiku-5-5",
      retry: "claude-sonnet-5-5",
    });
  });

  it("STT_PROVIDER=deepgram con STT_API_KEY configura la voz", () => {
    const services = buildServices({ STT_PROVIDER: "deepgram", STT_API_KEY: "dg" });
    expect(services.voice?.name).toBe("deepgram");
    expect(services.usdPerMinute).toBeNull();
  });
});
