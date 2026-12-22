import { randomUUID } from "node:crypto";

import { Id, Pt, Rotation } from "@arquiagent/ops-schema";
import { View } from "@arquiagent/plan-contract";
import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { placedText, placeProduct, whyNot } from "../../../../../lib/library/place";
import { getProduct } from "../../../../../lib/library/store";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { proposeCommand } from "../../../../../lib/plans/commands";
import { once } from "../../../../../lib/plans/once";
import { loadPlan } from "../../../../../lib/plans/store";

const Body = z.strictObject({
  /** Id de la librería, o `base:<tipo>`. */
  product: z.string().min(1).max(64),
  /** Dónde se soltó, en mm del plano: el centro de la pieza. */
  at: Pt,
  rotation: Rotation.optional(),
  /** Id de la pieza nueva, si la pantalla ya la está mostrando con uno. */
  id: Id.optional(),
  view: View,
  seen: z.string().max(100),
  selected: z.array(Id).max(50).default([]),
});

/** Pone en el plano un producto de la librería. Queda como propuesta, igual que otro cambio. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const planId = planIdOrThrow((await context.params).id);
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No entendí dónde ponerlo.");
      const {
        product: productId,
        at,
        rotation,
        id = `e-${randomUUID().slice(0, 8)}`,
        ...rest
      } = body.data;
      const product = await getProduct(db, member, productId);
      const problem = whyNot(product);
      if (problem) return jsonError(422, problem.code, problem.message);
      const plan = await loadPlan(db, planId, member.orgId);
      if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
      const commands = placeProduct(plan.doc, product, { id, at, rotation });
      if (!commands) return jsonError(422, "CANNOT", "No se puede poner en el plano.");
      const proposed = await proposeCommand(db, member, planId, {
        ...rest,
        commands,
        said: placedText(product),
        source: "button",
      });
      return Response.json({ ...proposed, piece: id });
    }),
  );
}
