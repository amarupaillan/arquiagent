import "server-only";

import { selectAiProvider } from "@arquiagent/ai-adapter";

import { limitedAi } from "../costs/shared";
import { fakeAi } from "../demo/flag";
import type { InterpretDeps } from "./interpret";

/** Una orden corta que demora más que esto ya no es corta: que la lea el lector grande. */
const TIMEOUT_MS = 20_000;

/**
 * IA chica para órdenes cortas (`AI_MODEL_COMMAND`). null: no hay proveedor configurado, o es la
 * demostración con el lector de mentira: ahí contestan las reglas y el resto lo lee ese lector.
 */
export function commandAi(
  meta: { orgId: string; projectId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
): Pick<InterpretDeps, "ai" | "model"> | null {
  if (fakeAi(env)) return null;
  const selected = selectAiProvider(env, { cliTimeoutMs: TIMEOUT_MS });
  if (selected === null) return null;
  return {
    model: env.AI_MODEL_COMMAND || "claude-haiku-5-5",
    ai: limitedAi({ provider: selected.primary, meta: { ...meta, purpose: "command" } }),
  };
}
