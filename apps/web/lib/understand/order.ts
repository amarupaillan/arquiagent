import { randomUUID } from "node:crypto";

import { Id } from "@arquiagent/ops-schema";
import { Hit, type PlanDoc, View } from "@arquiagent/plan-contract";
import { z } from "zod";

import { toExample } from "../corrections/similar.ts";
import type { CorrectionStore } from "../corrections/store.ts";
import type { Drawing } from "./component.ts";
import type { InterpretDeps } from "./interpret.ts";
import { onFloor } from "./floor.ts";
import { guidesFor } from "./guides.ts";
import { loadSkills } from "./knowledge.ts";
import { piecesOf } from "./pieces.ts";
import { type Answer, understand, type Understood } from "./route.ts";
import type { QuickContext } from "./quick.ts";
import { taughtUnit } from "./taught.ts";
import type { Applier, Resolver, Selected } from "./types.ts";

/** Lo que manda la pantalla en `POST /api/planos/[id]/orden`. */
export const OrderBody = z.strictObject({
  said: z.string().trim().min(1).max(2000),
  /** Ids de lo seleccionado. El tipo y el nombre los pone el servidor desde el plano. */
  selected: z.array(Id).max(50).default([]),
  view: View.default({ kind: "plan", rotation_deg: 0 }),
  hit: Hit.optional(),
  /** Lo que tenía en pantalla (ver `viewOf`). */
  seen: z.string().max(100),
  /** Pregunta que está contestando, si es el caso. */
  asked: z.string().max(300).optional(),
  /** Lo último que se conversó, para entender "no, la segunda". */
  recent: z
    .array(
      z.strictObject({
        said: z.string().max(500),
        answer: z.string().max(800),
        ids: z.array(Id).max(20),
      }),
    )
    .max(6)
    .default([]),
});
export type OrderBody = z.infer<typeof OrderBody>;

export interface OrderContext {
  orgId: string;
  userId: string;
  planId: string;
  revisionId: string | null;
  doc: PlanDoc;
  /** El plano sin la propuesta pendiente. */
  base?: PlanDoc | undefined;
  awaiting: QuickContext["awaiting"];
}

export interface OrderDeps {
  resolve: Resolver;
  apply: Applier;
  add?: InterpretDeps["add"];
  ai: Pick<InterpretDeps, "ai" | "model"> | null;
  drawing?: Drawing | undefined;
  second?: string | undefined;
  corrections: CorrectionStore;
  lessons: () => Promise<string[]>;
  skills?: typeof loadSkills;
  now?: () => Date;
  newId?: () => string;
}

export type OrderResult =
  { ok: true; answer: Answer; correction_id: string | null } | { ok: false; code: "UNKNOWN_PIECE" };

/**
 * Entiende una orden y la deja anotada como pendiente. No cambia el plano: devuelve las operaciones,
 * una pregunta o el aviso de que la lea el lector grande. Quien la aplique cierra la anotación con
 * `corrections.settle`.
 */
export async function takeOrder(
  body: OrderBody,
  context: OrderContext,
  deps: OrderDeps,
): Promise<OrderResult> {
  const pieces = new Map(piecesOf(context.doc).map((piece) => [piece.id, piece]));
  const selected: Selected[] = [];
  // Un punto del piso dice dónde, no de qué habla.
  const touched = body.hit && !onFloor(context.doc, body.hit) ? body.hit : null;
  for (const id of new Set([...body.selected, ...(touched ? [touched.entity_id] : [])])) {
    const piece = pieces.get(id);
    if (!piece) return { ok: false, code: "UNKNOWN_PIECE" };
    selected.push({ id, type: piece.type, label: piece.name });
  }
  const surface = body.view.kind;
  const types = [...new Set(selected.map((piece) => piece.type))];
  const skills = guidesFor("command", { surface, said: body.said, types });
  let similarIds: string[] = [];
  let loaded: Promise<string[]> | undefined;
  const lessonsOnce = (): Promise<string[]> => (loaded ??= deps.lessons());

  const { spent, ...answer }: Understood = await understand(
    {
      said: body.said,
      selected,
      doc: context.doc,
      view: body.view,
      hit: body.hit,
      asked: body.asked,
      base: context.base,
      recent: body.recent,
      awaiting: body.asked ? "question" : context.awaiting,
    },
    {
      resolve: deps.resolve,
      apply: deps.apply,
      ai: deps.ai,
      add: deps.add,
      drawing: deps.drawing,
      second: deps.second,
      taught: async () => taughtUnit(await lessonsOnce()),
      background: async () => {
        const [found, lessons, knowledge] = await Promise.all([
          deps.corrections.similar({ org: context.orgId, surface, types, said: body.said }),
          lessonsOnce(),
          (deps.skills ?? loadSkills)(skills),
        ]);
        similarIds = found.map((item) => item.id);
        return {
          similar: found.map(toExample).filter((example) => example !== null),
          lessons,
          knowledge,
        };
      },
    },
  );
  // Un control no enseña nada, y lo que escala lo anota quien termine leyéndolo.
  if (answer.kind === "control" || answer.kind === "escalate") {
    return { ok: true, answer, correction_id: null };
  }

  const id = (deps.newId ?? randomUUID)();
  const command = answer.commands[0];
  try {
    await deps.corrections.add({
      id,
      org_id: context.orgId,
      project_id: context.planId,
      user_id: context.userId,
      app: "arquiagent",
      at: (deps.now ?? (() => new Date()))().toISOString(),
      surface,
      asked: {
        transcript: body.said,
        stroke_ids: [],
        selected: selected.map(({ id: pieceId, type, label }) => ({
          id: pieceId,
          type,
          ...(label ? { label } : {}),
        })),
      },
      context: { revision_id: context.revisionId, entity_types: types },
      agent: {
        model: spent?.model ?? "reglas",
        skills: spent ? skills : [],
        similar_ids: similarIds,
        understood: understoodText(answer),
        // El contrato guarda una sola orden; con varias, mandan las operaciones.
        ...(command && answer.commands.length === 1 ? { command } : {}),
        ops: answer.kind === "ops" ? answer.ops : [],
      },
      ...(spent
        ? {
            cost: {
              input_tokens: spent.input_tokens,
              output_tokens: spent.output_tokens,
              ms: spent.ms,
            },
          }
        : {}),
      outcome: "pending",
    });
  } catch (error) {
    // Aprender es secundario: si no se pudo anotar, la persona igual recibe su respuesta.
    const name = error instanceof Error ? error.name : "desconocido";
    console.error(JSON.stringify({ event: "correction_not_saved", name }));
    return { ok: true, answer, correction_id: null };
  }
  return { ok: true, answer, correction_id: id };
}

function understoodText(answer: Exclude<Answer, { kind: "control" | "escalate" }>): string {
  const text =
    answer.kind === "ops" ? answer.said : answer.kind === "question" ? answer.text : answer.message;
  return text.slice(0, 1000);
}
