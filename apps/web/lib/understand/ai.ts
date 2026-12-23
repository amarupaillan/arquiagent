import "server-only";

import { selectAiProvider } from "@arquiagent/ai-adapter";

import { limitedAi } from "../costs/shared";
import { fakeAi } from "../demo/flag";
import type { InterpretDeps } from "./interpret";
import type { Rung } from "./solve/solver";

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

/** Resolver mira el plano y lo conversado: demora más que una orden corta, pero alguien espera. */
const SOLVE_TIMEOUT_MS = 60_000;

/**
 * Los modelos que buscan cómo resolver lo que nadie entendió, del más barato al más capaz: el de las
 * órdenes cortas y después `AI_MODEL_SOLVE`. Vacía: no hay proveedor, o es la demostración. Pasan por
 * el mismo registro de costos y el mismo tope diario.
 */
export function solveLadder(
  meta: { orgId: string; projectId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
): Rung[] {
  if (fakeAi(env)) return [];
  const selected = selectAiProvider(env, { cliTimeoutMs: SOLVE_TIMEOUT_MS });
  if (selected === null) return [];
  const ai = limitedAi({ provider: selected.primary, meta: { ...meta, purpose: "solve" } });
  const small = env.AI_MODEL_COMMAND || "claude-haiku-5-5";
  const big = env.AI_MODEL_SOLVE || "claude-opus-5-5";
  return [...new Set([small, big])].map((model) => ({ ai, model }));
}
