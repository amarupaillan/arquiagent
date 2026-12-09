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

describe("STT_USD_PER_MINUTE (configuración)", () => {
  it("un valor negativo es un error de configuración", () => {
    expect(() => buildServices({ STT_USD_PER_MINUTE: "-1" })).toThrow(/STT_USD_PER_MINUTE/);
  });
  it("un valor no numérico es un error de configuración", () => {
    expect(() => buildServices({ STT_USD_PER_MINUTE: "barato" })).toThrow(/STT_USD_PER_MINUTE/);
  });
  it("vacío significa sin precio y un valor válido se usa", () => {
    expect(buildServices({ STT_USD_PER_MINUTE: "" }).usdPerMinute).toBeNull();
    expect(buildServices({ STT_USD_PER_MINUTE: "0.01" }).usdPerMinute).toBe(0.01);
  });
});

describe("configuración inválida al cargar servicios (respuesta controlada)", () => {
  it("STT_USD_PER_MINUTE negativo → resultado CONFIG_INVALID, sin excepción", async () => {
    const { toServicesResult } = await import("../lib/services");
    const result = toServicesResult({ STT_USD_PER_MINUTE: "-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("CONFIG_INVALID");
      expect(result.message).toMatch(/STT_USD_PER_MINUTE/);
    }
  });
  it("configuración válida → ok con servicios", async () => {
    const { toServicesResult } = await import("../lib/services");
    expect(toServicesResult({}).ok).toBe(true);
  });
});
