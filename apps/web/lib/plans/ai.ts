import "server-only";

import { AiError, type ObjectRequest, selectAiProvider } from "@arquiagent/ai-adapter";

import { limitedAi } from "../costs/shared";
import type { SketchAi } from "../sketch/read";

const EFFORTS: ReadonlyArray<NonNullable<ObjectRequest["effort"]>> = ["low", "medium", "high"];
/** Una foto cargada de medidas puede demorar más que un trazo suelto. */
const TIMEOUT_MS = 300_000;

export interface SketchAiConfig {
  ai: SketchAi;
  model: string;
  effort: NonNullable<ObjectRequest["effort"]>;
}

/** IA que lee los croquis, según el entorno (D44). null: no hay ninguna configurada. */
export function sketchAi(
  meta: { orgId: string; projectId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
): SketchAiConfig | null {
  const selected = selectAiProvider(env, { cliTimeoutMs: TIMEOUT_MS });
  if (selected === null) return null;
  const limited = limitedAi({ provider: selected.primary, meta: { ...meta, purpose: "sketch" } });
  const model = env.AI_MODEL_SKETCH || "claude-opus-5-5";
  const fallback = env.AI_MODEL_SKETCH_FALLBACK || "claude-sonnet-5-5";
  const effort = EFFORTS.find((value) => value === env.AI_SKETCH_EFFORT) ?? "low";
  return {
    model,
    effort,
    ai: {
      async generateObject(request) {
        try {
          return await limited.generateObject(request);
        } catch (error) {
          // La suscripción tiene un límite propio para el modelo grande: el otro sigue disponible.
          if (
            error instanceof AiError &&
            error.code === "USAGE_LIMIT" &&
            request.model !== fallback
          ) {
            return await limited.generateObject({ ...request, model: fallback });
          }
          throw error;
        }
      },
    },
  };
}
