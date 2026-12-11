import { describe, expect, it } from "vitest";

import {
  ANTHROPIC_PRICES,
  createFakeAiProvider,
  createMeteredAi,
  selectAiProvider,
  type CallRecord,
} from "../src/index.ts";
import { withUsageLimitFallback } from "../src/providers/fallback.ts";
import { sharedLimiter } from "../src/cli/limiter.ts";
import { AiError, type AiProvider, type ObjectRequest } from "../src/types.ts";

const request: ObjectRequest = {
  model: "claude-haiku-5-5",
  system: "sistema",
  prompt: "hola",
  schema: { type: "object" },
  toolName: "t",
  maxTokens: 100,
};

const meta = { orgId: "org-1", projectId: "p-1", purpose: "interpret" };

function limitedSubscription(name: string): AiProvider {
  return {
    name,
    billing: "subscription",
    generateObject: async () => {
      throw new AiError("USAGE_LIMIT", "límite");
    },
  };
}

function subscriptionOk(name: string): AiProvider {
  return {
    name,
    billing: "subscription",
    generateObject: async () => ({
      output: { ok: true },
      usage: { inputTokens: 5, outputTokens: 6 },
      model: "codex-default",
      stopReason: "stop",
      provider: name,
      billing: "subscription",
    }),
  };
}

describe("withUsageLimitFallback", () => {
  it("con límite de uso en el principal responde con el respaldo y lo marca", async () => {
    const provider = withUsageLimitFallback(
      limitedSubscription("claude-subscription"),
      subscriptionOk("codex-subscription"),
    );
    const response = await provider.generateObject(request);
    expect(response.provider).toBe("codex-subscription");
    expect(response.fallbackFrom).toBe("claude-subscription");
    expect(response.billing).toBe("subscription");
  });

  it("otros errores del principal no activan el respaldo", async () => {
    const fallback = createFakeAiProvider({ replies: [{ output: { ok: true } }] });
    const primary: AiProvider = {
      name: "claude-subscription",
      billing: "subscription",
      generateObject: async () => {
        throw new AiError("UPSTREAM", "caída");
      },
    };
    const provider = withUsageLimitFallback(primary, fallback);
    await expect(provider.generateObject(request)).rejects.toMatchObject({ code: "UPSTREAM" });
    expect(fallback.calls).toHaveLength(0);
  });

  it("sin límite, la respuesta del principal no se marca como respaldo", async () => {
    const primary = subscriptionOk("claude-subscription");
    const provider = withUsageLimitFallback(primary, subscriptionOk("codex-subscription"));
    const response = await provider.generateObject(request);
    expect(response.fallbackFrom).toBeUndefined();
    expect(response.provider).toBe("claude-subscription");
  });

  it("el registro de costo muestra el proveedor efectivo y el principal del que se cayó", async () => {
    const rows: CallRecord[] = [];
    const provider = withUsageLimitFallback(
      limitedSubscription("claude-subscription"),
      subscriptionOk("codex-subscription"),
    );
    const metered = createMeteredAi({
      provider,
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
    });
    await metered.generateObject(request, meta);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: "codex-subscription",
      fallbackFrom: "claude-subscription",
      usd: 0,
      ok: true,
    });
  });
});

describe("createMeteredAi con proveedores por suscripción", () => {
  it("registra USD 0 y no exige precio para un modelo sin tarifa", async () => {
    const rows: CallRecord[] = [];
    const metered = createMeteredAi({
      provider: subscriptionOk("claude-subscription"),
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
    });
    await metered.generateObject({ ...request, model: "modelo-sin-precio" }, meta);
    expect(rows[0]).toMatchObject({ provider: "claude-subscription", usd: 0, inputTokens: 5 });
  });

  it("un fallo por límite se registra con USD 0 y su código", async () => {
    const rows: CallRecord[] = [];
    const metered = createMeteredAi({
      provider: limitedSubscription("claude-subscription"),
      prices: ANTHROPIC_PRICES,
      sink: { record: (row) => void rows.push(row) },
    });
    await expect(metered.generateObject(request, meta)).rejects.toMatchObject({
      code: "USAGE_LIMIT",
    });
    expect(rows[0]).toMatchObject({ ok: false, errorCode: "USAGE_LIMIT", usd: 0 });
  });
});

describe("sharedLimiter (máximo 2 llamadas simultáneas por CLI)", () => {
  it("la misma clave comparte el semáforo y nunca corre más de 2 a la vez", async () => {
    expect(sharedLimiter("claude")).toBe(sharedLimiter("claude"));
    expect(sharedLimiter("claude")).not.toBe(sharedLimiter("codex"));

    const limiter = sharedLimiter("test-cap");
    let active = 0;
    let peak = 0;
    const task = () =>
      limiter.run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        return "ok";
      });
    const results = await Promise.all([task(), task(), task(), task(), task()]);
    expect(results).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    expect(peak).toBe(2);
  });
});

describe("selectAiProvider (variables de entorno)", () => {
  it("sin AI_PROVIDER pero con ANTHROPIC_API_KEY usa Anthropic (compatibilidad)", () => {
    const selected = selectAiProvider({ ANTHROPIC_API_KEY: "clave-de-prueba" });
    expect(selected?.primary.name).toBe("anthropic");
    expect(selected?.fallback).toBeNull();
  });

  it("sin nada configurado devuelve null", () => {
    expect(selectAiProvider({})).toBeNull();
  });

  it("AI_PROVIDER=claude-cli usa la suscripción de Claude", () => {
    const selected = selectAiProvider({ AI_PROVIDER: "claude-cli" });
    expect(selected?.primary.name).toBe("claude-subscription");
    expect(selected?.primary.billing).toBe("subscription");
  });

  it("AI_FALLBACK_PROVIDER agrega respaldo (sin llamar a ninguna CLI real)", () => {
    const selected = selectAiProvider({
      AI_PROVIDER: "claude-cli",
      AI_FALLBACK_PROVIDER: "codex-cli",
    });
    expect(selected?.fallback?.name).toBe("codex-subscription");
    expect(selected?.primary.name).toBe("claude-subscription");
  });

  it("un proveedor desconocido o un respaldo igual al principal es error de configuración", () => {
    expect(() => selectAiProvider({ AI_PROVIDER: "openai" })).toThrow(/AI_PROVIDER/);
    expect(() =>
      selectAiProvider({ AI_PROVIDER: "claude-cli", AI_FALLBACK_PROVIDER: "claude-cli" }),
    ).toThrow(/AI_FALLBACK_PROVIDER/);
  });

  it("anthropic sin clave es configuración incompleta (null, no error)", () => {
    expect(selectAiProvider({ AI_PROVIDER: "anthropic" })).toBeNull();
  });

  it("en Vercel los proveedores por CLI responden NOT_CONFIGURED al llamar", async () => {
    const selected = selectAiProvider({ AI_PROVIDER: "claude-cli", VERCEL: "1" });
    await expect(selected!.primary.generateObject(request)).rejects.toMatchObject({
      code: "NOT_CONFIGURED",
    });
  });
});
