import { Id } from "@arquiagent/ops-schema";
import { Command, View } from "@arquiagent/plan-contract";
import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { proposeCommand } from "../../../../../lib/plans/commands";

const Body = z.strictObject({
  command: Command,
  view: View,
  said: z.string().trim().min(1).max(2200),
  seen: z.string().max(100),
  selected: z.array(Id).max(50).default([]),
  /** Anotación de la frase, si esto contesta una pregunta que salió de ella. */
  correction: z.uuid().optional(),
  /** Un gesto del diseñador: no se junta con otros, para que se pueda deshacer solo. */
  hand: z.literal(true).optional(),
});

/** Un cambio hecho con los botones o el teclado: queda como propuesta, sin IA. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No entendí ese cambio.");
      const { command, correction, hand, ...rest } = body.data;
      return Response.json(
        await proposeCommand(db, member, id, {
          ...rest,
          commands: [command],
          source: hand ? "hand" : "button",
          ...(correction ? { correctionId: correction } : {}),
        }),
      );
    }),
  );
}
