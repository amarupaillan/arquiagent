import { Id } from "@arquiagent/ops-schema";
import { Hit, readPlan, View } from "@arquiagent/plan-contract";
import { z } from "zod";

import { DailyLimitError } from "../../../../../lib/costs/shared";
import { readFinish } from "../../../../../lib/finishes/model";
import { talkOf } from "../../../../../lib/finishes/talk";
import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { stillCurrent } from "../../../../../lib/plans/state";
import { loadPlan } from "../../../../../lib/plans/store";
import { commandAi } from "../../../../../lib/understand/ai";

const Body = z.strictObject({
  said: z.string().trim().min(1).max(600),
  seen: z.string().max(100),
  view: View,
  hit: Hit.optional(),
  selected: z.array(Id).max(50).default([]),
  /** Dónde quedó la última terminación de la conversación. */
  last: z.array(z.string().max(200)).max(20).default([]),
  /** Lo último que se conversó: "no, 20x20" no se entiende sin eso. */
  turns: z
    .array(
      z.strictObject({
        said: z.string().max(300),
        answer: z.string().max(400),
        options: z.array(z.string().max(300)).max(6).optional(),
      }),
    )
    .max(6)
    .default([]),
});

/**
 * Lee con la IA chica una frase sobre terminaciones que las reglas no entendieron completa. No guarda
 * nada: la pantalla propone lo que resulte por `/cambio`, que lo calcula y lo comprueba de nuevo.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No entendí ese pedido.");
      const { said, seen, turns, ...around } = body.data;
      const plan = await loadPlan(db, id, member.orgId);
      if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
      if (!stillCurrent(seen, plan)) {
        return jsonError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");
      }
      const read = readPlan(plan.doc);
      if (!read.ok) {
        return jsonError(409, "UNREADABLE", "No pude abrir este plano. Avise antes de seguir.");
      }
      const ai = commandAi({ orgId: member.orgId, projectId: id });
      if (!ai) return Response.json({ kind: "unavailable" });
      try {
        const talk = talkOf({ plan: read.plan, ...around });
        return Response.json(await readFinish({ said, talk, turns, at: around.hit?.point }, ai));
      } catch (error) {
        if (error instanceof DailyLimitError)
          return jsonError(429, "AI_DAILY_LIMIT", error.message);
        throw error;
      }
    }),
  );
}
