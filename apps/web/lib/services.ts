import {
  ANTHROPIC_PRICES,
  createDeepgramVoiceProvider,
  createMeteredAi,
  selectAiProvider,
  type MeteredAi,
  type PriceTable,
  type VoiceProvider,
} from "@arquiagent/ai-adapter";

import type { AuthPort } from "./auth.ts";
import { createMemoryLedger, llmLedgerSink, type CostLedgerWriter } from "./costs/ledger.ts";
import type { InterpretDeps } from "./interpret/pipeline.ts";
import { createMemoryStore, type InterpretStore } from "./interpret/store.ts";

export interface AppServices {
  /** Null hasta que exista el mecanismo de sesión (W09): las rutas quedan cerradas (503). */
  auth: AuthPort | null;
  interpret: InterpretDeps | null;
  voice: VoiceProvider | null;
  ledger: CostLedgerWriter;
  usdPerMinute: number | null;
}

/**
 * STT_USD_PER_MINUTE: vacío = sin precio (costo 0 marcado como pendiente). Si tiene valor
 * debe ser un número finito mayor o igual que 0; si no, es un error de configuración.
 */
export function parseUsdPerMinute(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(
      "Configuración inválida: STT_USD_PER_MINUTE debe ser un número finito mayor o igual que 0.",
    );
  }
  return value;
}

/**
 * Compone los servicios desde variables de entorno (.env.example). Sin proveedor, la
 * parte correspondiente queda en null y la ruta responde 503 controlado.
 * El almacén y el libro de costos son en memoria hasta que exista la base (W09).
 */
export function buildServices(env: Readonly<Record<string, string | undefined>>): AppServices {
  const ledger = createMemoryLedger();
  const store: InterpretStore = createMemoryStore();
  const prices: PriceTable = ANTHROPIC_PRICES;

  // AI_PROVIDER / AI_FALLBACK_PROVIDER (D44). Configuración contradictoria lanza error (CONFIG_INVALID).
  let interpret: InterpretDeps | null = null;
  const selected = selectAiProvider(env);
  if (selected) {
    const ai: MeteredAi = createMeteredAi({
      provider: selected.primary,
      prices,
      sink: llmLedgerSink(ledger),
    });
    interpret = {
      ai,
      prices,
      models: {
        interpret: env.AI_MODEL_INTERPRET || "claude-haiku-5-5",
        retry: env.AI_MODEL_RETRY || "claude-sonnet-5-5",
      },
      store,
    };
  }

  const voice =
    env.STT_PROVIDER === "deepgram" && env.STT_API_KEY
      ? createDeepgramVoiceProvider({ apiKey: env.STT_API_KEY })
      : null;
  const usdPerMinute = parseUsdPerMinute(env.STT_USD_PER_MINUTE);

  return { auth: null, interpret, voice, ledger, usdPerMinute };
}

export type ServicesResult =
  { ok: true; services: AppServices } | { ok: false; code: "CONFIG_INVALID"; message: string };

/** Versión sin excepciones: una configuración inválida es un resultado, no un throw en la ruta. */
export function toServicesResult(
  env: Readonly<Record<string, string | undefined>>,
): ServicesResult {
  try {
    return { ok: true, services: buildServices(env) };
  } catch (error) {
    return { ok: false, code: "CONFIG_INVALID", message: (error as Error).message };
  }
}

let cached: ServicesResult | null = null;

/** Servicios de la aplicación (una sola instancia por proceso). */
export function getServicesResult(): ServicesResult {
  cached ??= toServicesResult(process.env);
  return cached;
}
