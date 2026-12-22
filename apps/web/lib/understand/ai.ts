import "server-only";

import { ANTHROPIC_PRICES, createMeteredAi, selectAiProvider } from "@arquiagent/ai-adapter";

import { createMemoryLedger, llmLedgerSink } from "../costs/ledger";
import type { InterpretDeps } from "./interpret";

/** Una orden corta que demora más que esto ya no es corta: que la lea el lector grande. */
const TIMEOUT_MS = 20_000;

/** IA chica para órdenes cortas (`AI_MODEL_COMMAND`). null: no hay proveedor configurado. */
export function commandAi(
  meta: { orgId: string; projectId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
): Pick<InterpretDeps, "ai" | "model"> | null {
  const selected = selectAiProvider(env, { cliTimeoutMs: TIMEOUT_MS });
  if (selected === null) return null;
  const metered = createMeteredAi({
    provider: selected.primary,
    prices: ANTHROPIC_PRICES,
    sink: llmLedgerSink(createMemoryLedger()),
  });
  return {
    model: env.AI_MODEL_COMMAND || "claude-haiku-5-5",
    ai: {
      generateObject: (request) => metered.generateObject(request, { ...meta, purpose: "command" }),
    },
  };
}
