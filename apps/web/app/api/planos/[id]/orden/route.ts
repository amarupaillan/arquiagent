import { randomUUID } from "node:crypto";

import { isLocked } from "@arquiagent/ops-schema";
import { type CommandOption, type Hit, type PlanDoc, readPlan } from "@arquiagent/plan-contract";

import type { Member } from "../../../../../lib/auth/session";
import { corrections } from "../../../../../lib/corrections/store";
import { DailyLimitError } from "../../../../../lib/costs/shared";
import { jsonError } from "../../../../../lib/http";
import { type AddInput, addPieces } from "../../../../../lib/library/add";
import { GENERIC } from "../../../../../lib/library/kinds";
import { lockedAnswer } from "../../../../../lib/library/locked";
import { asksProduct, type Said, type SayInput, sayProduct } from "../../../../../lib/library/say";
import { sayDoor, speaksOfDoor } from "../../../../../lib/library/say-door";
import { listProducts } from "../../../../../lib/library/store";
import type { Product } from "../../../../../lib/library/types";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { proposeCommand } from "../../../../../lib/plans/commands";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { stillCurrent, viewOf } from "../../../../../lib/plans/state";
import { type Db, keepProposal, learnedNotes, loadPlan } from "../../../../../lib/plans/store";
import { commandAi } from "../../../../../lib/understand/ai";
import { alone } from "../../../../../lib/understand/alone";
import { standingIn } from "../../../../../lib/understand/new-wall";
import { planDrawingOf } from "../../../../../lib/understand/drawing";
import { OrderBody, takeOrder } from "../../../../../lib/understand/order";
import { planApplier, planResolver } from "../../../../../lib/understand/resolver";
import { type Answer, unlocked } from "../../../../../lib/understand/route";

const busy = (): Response =>
  jsonError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");

/**
 * Entiende una corrección corta sobre lo que está en pantalla. Si queda claro qué hacer, la deja aquí
 * mismo como propuesta: de la pantalla nunca vuelven operaciones. El plano guardado no cambia.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = OrderBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No entendí ese pedido.");
      if (isWorking(jobOf(id))) return busy();
      return (await alone(id, () => answer(id, body.data, db, member))) ?? busy();
    }),
  );
}

/** Una puerta no es de la librería: va en un muro. */
const says = (input: SayInput): Said | null =>
  sayDoor(input) ?? (asksProduct(input.said) ? sayProduct(input) : null);

async function answer(id: string, order: OrderBody, db: Db, member: Member): Promise<Response> {
  const plan = await loadPlan(db, id, member.orgId);
  if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
  if (!stillCurrent(order.seen, plan)) {
    return jsonError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");
  }
  const read = readPlan(plan.doc);
  if (!read.ok) {
    return jsonError(409, "UNREADABLE", "No pude abrir este plano. Avise antes de seguir.");
  }

  const questions = plan.messages.at(-1)?.reply?.details.questions.length ?? 0;
  const adding = async (): Promise<AddInput> => ({
    doc: read.plan,
    view: order.view,
    hit: pointOf(order, read.plan),
    selected: order.selected,
    // El recinto elegido, o aquel donde está parado en la maqueta.
    space:
      order.selected.find((item) => read.plan.spaces[item]) ??
      standingIn(read.plan, order.view)?.space,
    products: await productsOf(db, member),
    newId: () => `e-${randomUUID().slice(0, 8)}`,
  });
  /**
   * Un pedido nuevo da por buena la propuesta anterior (D53), también si hay que preguntar algo antes
   * de hacerlo. Contestar esa pregunta (`asked`) no es un pedido nuevo.
   */
  const keep = async (): Promise<{ seen?: string }> =>
    plan.pendingId === null || order.asked
      ? {}
      : { seen: viewOf(await keepProposal(db, member, id, order.seen), null) };
  const free = questions === 0 && !order.asked;
  // "Pon un horno Unox acá": lo que está en la librería se pone sin IA. null: que siga la frase.
  const product =
    !free || (!asksProduct(order.said) && !speaksOfDoor(order.said))
      ? null
      : says({ ...(await adding()), said: order.said });
  if (product && product.kind !== "commands") {
    const kept = product.kind === "question" ? await keep() : {};
    return Response.json({ ...product, ...kept, correction_id: null });
  }
  if (product) {
    const { said, seen, view, selected } = order;
    const { commands } = product;
    const input = { commands, view, said, seen, selected, source: "phrase" } as const;
    return Response.json({ ...(await proposeCommand(db, member, id, input)), correction_id: null });
  }
  try {
    const result = await takeOrder(
      order,
      {
        orgId: member.orgId,
        userId: member.userId,
        planId: id,
        revisionId: plan.current?.id ?? null,
        doc: read.plan,
        base: plan.base,
        // Con una pregunta abierta, un "sí" la contesta a ella: no acepta la propuesta.
        awaiting: questions > 0 ? "question" : plan.pendingId !== null ? "proposal" : null,
      },
      {
        resolve: planResolver,
        apply: planApplier,
        add: async (pieces) => addPieces(await adding(), pieces),
        ai: commandAi({ orgId: member.orgId, projectId: id }),
        drawing: planDrawingOf,
        second: process.env.AI_MODEL_COMMAND_RETRY || undefined,
        corrections: corrections(),
        lessons: () => learnedNotes(db, member.orgId),
      },
    );
    if (!result.ok) {
      return jsonError(409, "UNKNOWN_PIECE", "Esa pieza ya no está en el plano. Tóquela de nuevo.");
    }
    const understood = result.answer;
    const { correction_id } = result;
    if (understood.kind === "question") {
      const locked = await lockedPiece(understood, read.plan, order, () => productsOf(db, member));
      return Response.json({ ...understood, ...locked, ...(await keep()), correction_id });
    }
    if (understood.kind !== "ops") return Response.json({ ...understood, correction_id });
    const proposed = await proposeCommand(db, member, id, {
      commands: understood.commands,
      view: order.view,
      said: order.said,
      seen: order.seen,
      selected: order.selected,
      source: "phrase",
      ...(correction_id ? { correctionId: correction_id } : {}),
    });
    return Response.json({ ...proposed, correction_id });
  } catch (error) {
    if (error instanceof DailyLimitError) return jsonError(429, "AI_DAILY_LIMIT", error.message);
    throw error;
  }
}

/** Quiso cambiar un producto de marca: no se modifica, y se le ofrecen otros modelos o una copia. */
async function lockedPiece(
  { commands }: Extract<Answer, { kind: "question" }>,
  doc: PlanDoc,
  { view }: OrderBody,
  products: () => Promise<readonly Product[]>,
): Promise<{ text: string; options: CommandOption[] } | null> {
  const [command] = commands;
  if (!command || !("id" in command) || !isLocked(doc.equipment[command.id] ?? {})) return null;
  const wanted = planResolver(unlocked(doc, command.id), command, view);
  return lockedAnswer({
    doc,
    id: command.id,
    products: await products(),
    then: wanted.kind === "ops" ? wanted.ops : [],
  });
}

/** El punto que tocó. Si tocó la pieza elegida, eso dice de cuál habla y no dónde poner otra. */
function pointOf({ hit, view, selected }: OrderBody, doc: PlanDoc): Hit | undefined {
  const at = hit ?? (view.kind === "scene" ? view.hit : undefined);
  return at && doc.equipment[at.entity_id] && selected.includes(at.entity_id) ? undefined : at;
}

/** Sin librería todavía quedan las piezas genéricas: hablarle al plano no depende de ella. */
const productsOf = (db: Db, member: Member): Promise<readonly Product[]> =>
  listProducts(db, member).catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "desconocido";
    console.error(JSON.stringify({ event: "library_unavailable", name }));
    return GENERIC;
  });
