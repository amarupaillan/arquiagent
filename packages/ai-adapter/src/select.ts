import { createAnthropicProvider } from "./providers/anthropic.ts";
import { createClaudeCliProvider } from "./providers/claude-cli.ts";
import { createCodexCliProvider } from "./providers/codex-cli.ts";
import { withUsageLimitFallback } from "./providers/fallback.ts";
import { createFakeAiProvider } from "./providers/fake.ts";
import type { AiProvider } from "./types.ts";

export type ProviderKind = "claude-cli" | "codex-cli" | "anthropic" | "fake";
const KINDS: readonly ProviderKind[] = ["claude-cli", "codex-cli", "anthropic", "fake"];

export interface SelectedAi {
  /** Principal (con respaldo envuelto si `AI_FALLBACK_PROVIDER` está definido). */
  primary: AiProvider;
  /** Respaldo tal cual, o null. */
  fallback: AiProvider | null;
}

type Env = Readonly<Record<string, string | undefined>>;

function parseKind(raw: string, variable: string): ProviderKind {
  if ((KINDS as readonly string[]).includes(raw)) return raw as ProviderKind;
  throw new Error(
    `Configuración inválida: ${variable} debe ser uno de ${KINDS.join(", ")} (recibido otro valor).`,
  );
}

export interface SelectOptions {
  /** Tiempo máximo de cada llamada a una CLI. Por defecto, el del adaptador. */
  cliTimeoutMs?: number;
}

function build(
  kind: ProviderKind,
  env: Env,
  variable: string,
  options: SelectOptions,
): AiProvider | null {
  const timeout = options.cliTimeoutMs === undefined ? {} : { timeoutMs: options.cliTimeoutMs };
  switch (kind) {
    case "claude-cli":
      return createClaudeCliProvider({ source: env, ...timeout });
    case "codex-cli":
      return createCodexCliProvider({
        source: env,
        ...timeout,
        allowToolsForSyntheticOnly: env.AI_ALLOW_TOOLS_FOR_SYNTHETIC_ONLY === "1",
        model: env.AI_CODEX_MODEL || undefined,
      });
    case "anthropic":
      if (!env.ANTHROPIC_API_KEY) {
        if (variable === "AI_FALLBACK_PROVIDER") {
          throw new Error(
            "Configuración inválida: AI_FALLBACK_PROVIDER=anthropic requiere ANTHROPIC_API_KEY.",
          );
        }
        return null;
      }
      return createAnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY });
    case "fake":
      // Solo para pruebas y desarrollo sin red: sin respuestas programadas, cada llamada falla.
      return createFakeAiProvider({ replies: [], name: "fake" });
  }
}

/**
 * Elige el proveedor desde variables de entorno (D44):
 * - `AI_PROVIDER`: `claude-cli` | `codex-cli` | `anthropic` | `fake`.
 * - `AI_FALLBACK_PROVIDER` (opcional): respaldo que solo entra por límite de uso.
 * - Sin `AI_PROVIDER`: compatibilidad con la versión anterior (Anthropic si hay clave).
 * Devuelve null si no hay proveedor utilizable (la ruta responde 503 controlado).
 * Configuración contradictoria lanza error: se detecta al arrancar, no en una llamada.
 */
export function selectAiProvider(env: Env, options: SelectOptions = {}): SelectedAi | null {
  const primaryRaw = env.AI_PROVIDER?.trim() ?? "";
  const fallbackRaw = env.AI_FALLBACK_PROVIDER?.trim() ?? "";

  if (!primaryRaw) {
    if (fallbackRaw) {
      throw new Error("Configuración inválida: AI_FALLBACK_PROVIDER requiere AI_PROVIDER.");
    }
    if (!env.ANTHROPIC_API_KEY) return null;
    return { primary: createAnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY }), fallback: null };
  }

  const primaryKind = parseKind(primaryRaw, "AI_PROVIDER");
  const fallbackKind = fallbackRaw ? parseKind(fallbackRaw, "AI_FALLBACK_PROVIDER") : null;
  if (fallbackKind === primaryKind) {
    throw new Error(
      "Configuración inválida: AI_FALLBACK_PROVIDER debe ser distinto de AI_PROVIDER.",
    );
  }

  const primary = build(primaryKind, env, "AI_PROVIDER", options);
  if (!primary) return null;
  if (!fallbackKind) return { primary, fallback: null };

  const fallback = build(fallbackKind, env, "AI_FALLBACK_PROVIDER", options);
  if (!fallback) return { primary, fallback: null };
  return { primary: withUsageLimitFallback(primary, fallback), fallback };
}
