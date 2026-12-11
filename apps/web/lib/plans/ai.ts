import "server-only";

import {
  AiError,
  ANTHROPIC_PRICES,
  createMeteredAi,
  type ObjectRequest,
  selectAiProvider,
} from "@arquiagent/ai-adapter";

import { createMemoryLedger, llmLedgerSink } from "../costs/ledger";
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
  const metered = createMeteredAi({
    provider: selected.primary,
    prices: ANTHROPIC_PRICES,
    sink: llmLedgerSink(createMemoryLedger()),
  });
  const model = env.AI_MODEL_SKETCH || "claude-opus-5-5";
  const fallback = env.AI_MODEL_SKETCH_FALLBACK || "claude-sonnet-5-5";
  const effort = EFFORTS.find((value) => value === env.AI_SKETCH_EFFORT) ?? "low";
  const call = (request: ObjectRequest) =>
    metered.generateObject(request, { ...meta, purpose: "sketch" });
  return {
    model,
    effort,
    ai: {
      async generateObject(request) {
        try {
          return await call(request);
        } catch (error) {
          // La suscripción tiene un límite propio para el modelo grande: el otro sigue disponible.
          if (
            error instanceof AiError &&
            error.code === "USAGE_LIMIT" &&
            request.model !== fallback
          ) {
            return await call({ ...request, model: fallback });
          }
          throw error;
        }
      },
    },
  };
}
