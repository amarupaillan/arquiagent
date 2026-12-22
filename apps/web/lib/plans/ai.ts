import "server-only";

import { AiError, type ObjectRequest, selectAiProvider } from "@arquiagent/ai-adapter";

import { limitedAi } from "../costs/shared";
import type { SketchAi } from "../sketch/read";
import type { SecondLookOptions } from "../sketch/second-look";

const EFFORTS: ReadonlyArray<NonNullable<ObjectRequest["effort"]>> = ["low", "medium", "high"];
/** Una foto cargada de medidas puede demorar más que un trazo suelto. */
const TIMEOUT_MS = 300_000;
/** La segunda mirada ocupa un turno de la CLI: si se cuelga, lo suelta pronto. */
const CHECK_TIMEOUT_MS = 45_000;
const DEFAULT_CHECK_MODEL = "claude-sonnet-5-6";

export interface SketchAiConfig {
  ai: SketchAi;
  model: string;
  effort: NonNullable<ObjectRequest["effort"]>;
  /** Segunda mirada a los números. Sin ella, la lectura funciona igual. */
  check?: SecondLookOptions;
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
  const check = checkerFor(meta, env);
  return {
    model,
    effort,
    ...(check ? { check } : {}),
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

/** `AI_MODEL_SKETCH_CHECK` vacía la apaga. Pasa por el mismo registro de costos y el mismo tope. */
function checkerFor(
  meta: { orgId: string; projectId: string },
  env: Readonly<Record<string, string | undefined>>,
): SecondLookOptions | null {
  const model = (env.AI_MODEL_SKETCH_CHECK ?? DEFAULT_CHECK_MODEL).trim();
  if (!model) return null;
  const selected = selectAiProvider(env, { cliTimeoutMs: CHECK_TIMEOUT_MS });
  if (selected === null) return null;
  const ai = limitedAi({
    provider: selected.primary,
    meta: { ...meta, purpose: "sketch_check" },
  });
  return { ai, model, effort: "low" };
}
