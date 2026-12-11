import { readFileSync } from "node:fs";

import {
  ANTHROPIC_PRICES,
  createFakeAiProvider,
  createMeteredAi,
  type ScriptedReply,
} from "@arquiagent/ai-adapter";
import type { Doc } from "@arquiagent/plan-core";

import type { InkStroke } from "../../lib/interpret/preclassify.ts";
import { createMemoryLedger } from "../../lib/costs/ledger.ts";
import { createMemoryStore } from "../../lib/interpret/store.ts";
import type { InterpretDeps } from "../../lib/interpret/pipeline.ts";

const FIXTURES = JSON.parse(
  readFileSync(new URL("../fixtures/interpret/replies.json", import.meta.url), "utf8"),
) as Record<
  string,
  { ops: unknown[]; confidence: number; question?: unknown; reading?: string } | "string"
>;

/** Respuesta programada a partir de un escenario de `replies.json`. */
export function scenario(name: string): ScriptedReply {
  const entry = FIXTURES[name];
  if (!entry || typeof entry === "string") throw new Error(`Falta el escenario ${name}`);
  return { output: entry, usage: { inputTokens: 1200, outputTokens: 180 } };
}

/** Plano de prueba: un muro w1 de 3 m, sin más entidades. */
export function sampleDoc(): Doc {
  return {
    walls: {
      w1: { id: "w1", a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, thickness: 150, kind: "existing" },
    },
    openings: {},
    soffits: {},
    equipment: {},
    dimensions: {},
    notes: {},
    underlays: {},
  };
}

/** Trazo horizontal de (100, 300) a (2900, 300), en mm. */
export function sampleStroke(id = "s1"): InkStroke {
  return {
    id,
    points: Array.from({ length: 21 }, (_, i) => ({ x: 100 + (2800 * i) / 20, y: 300 })),
  };
}

export function harness(replies: ScriptedReply[]) {
  const fake = createFakeAiProvider({ replies });
  const ledger = createMemoryLedger();
  const store = createMemoryStore();
  const ai = createMeteredAi({
    provider: fake,
    prices: ANTHROPIC_PRICES,
    sink: {
      record: (entry) =>
        void ledger.insert({
          request_id: entry.requestId,
          org_id: entry.orgId,
          project_id: entry.projectId ?? null,
          source: "llm",
          provider: entry.provider,
          ref: entry.model,
          usd: entry.usd,
          at: entry.at,
        }),
    },
  });
  let ids = 0;
  const deps: InterpretDeps = {
    ai,
    prices: ANTHROPIC_PRICES,
    models: { interpret: "claude-haiku-5-5", retry: "claude-sonnet-5-5" },
    store,
    now: () => new Date("2026-12-09T12:00:00.000Z"),
    clock: () => 0,
    newId: () => `id-${++ids}`,
  };
  return { deps, fake, ledger, store };
}

export const META = {
  orgId: "org-1",
  projectId: "00000000-0000-4000-8000-000000000001",
  purpose: "interpret",
};

/** Puerto de acceso de prueba: siempre devuelve la decisión dada (organización de la sesión). */
export function allowAuth(orgId = "org-sesion") {
  return {
    authorize: async () => ({ ok: true as const, scope: { orgId, userId: "u-test" } }),
  };
}

/** Identificador de proyecto válido (UUID) para las pruebas. */
export const UUID = "00000000-0000-4000-8000-000000000001";
