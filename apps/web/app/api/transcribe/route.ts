import { planPort } from "../../../lib/auth/plan-port";
import { dailyLimitUsd, sharedCosts } from "../../../lib/costs/shared";
import { jsonError } from "../../../lib/http";
import { getServicesResult } from "../../../lib/services";
import { handleTranscribe } from "../../../lib/transcribe";

export const runtime = "nodejs";

/** Voz a texto cuando el navegador no sabe dictar. Con la sesión de la persona y el tope del día. */
export async function POST(request: Request): Promise<Response> {
  const result = getServicesResult();
  if (!result.ok) return jsonError(503, result.code, result.message);
  const costs = sharedCosts();
  return handleTranscribe(request, {
    auth: planPort,
    voice: result.services.voice,
    ledger: costs,
    usdPerMinute: result.services.usdPerMinute,
    overLimit: async (orgId) => (await costs.spentToday(orgId)) >= dailyLimitUsd(),
  });
}
