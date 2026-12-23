import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { emptyScene } from "@arquiagent/scene-core";

import type { Member } from "../../../../../lib/auth/session";
import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { proposeCommand } from "../../../../../lib/plans/commands";
import { PlanError } from "../../../../../lib/plans/errors";
import { isWorking, jobOf } from "../../../../../lib/plans/jobs";
import { once } from "../../../../../lib/plans/once";
import { stillCurrent } from "../../../../../lib/plans/state";
import { type Db, learnedNotes, loadPlan } from "../../../../../lib/plans/store";
import { solveLadder } from "../../../../../lib/understand/ai";
import { alone } from "../../../../../lib/understand/alone";
import { piecesOf } from "../../../../../lib/understand/pieces";
import { planApplier, planResolver } from "../../../../../lib/understand/resolver";
import { SolveBody } from "../../../../../lib/understand/solve/body";
import {
  solve,
  type SolveInput,
  type SolveResult,
} from "../../../../../lib/understand/solve/solver";
import type { Selected } from "../../../../../lib/understand/types";

const busy = (): Response =>
  jsonError(409, "BUSY", "Todavía estoy con lo anterior. Espere a que termine.");

/**
 * Busca cómo resolver lo que las reglas no entendieron, o lo que no se pudo hacer. Contesta siempre
 * con algo hecho o con opciones para tocar. Lo del plano queda propuesto en azul; las terminaciones
 * viajan de vuelta, porque se guardan en el equipo. Nunca aprueba, publica ni manda a renderizar.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const id = planIdOrThrow((await context.params).id);
      const body = SolveBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "No pude leer ese pedido.");
      if (isWorking(jobOf(id))) return busy();
      return (await alone(id, () => answer(id, body.data, db, member))) ?? busy();
    }),
  );
}

async function answer(id: string, body: SolveBody, db: Db, member: Member): Promise<Response> {
  const plan = await loadPlan(db, id, member.orgId);
  if (!plan) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
  if (!stillCurrent(body.seen, plan)) {
    return jsonError(409, "STALE", "El plano cambió en otra pantalla. Mire la última versión.");
  }
  const read = readPlan(plan.doc);
  if (!read.ok) {
    return jsonError(409, "UNREADABLE", "No pude abrir este plano. Avise antes de seguir.");
  }
  const { seen, finishes, selected, ...rest } = body;
  const input: SolveInput = {
    ...rest,
    doc: read.plan,
    scene: { ...emptyScene(id), materials: finishes },
    selected: chosen(read.plan, selected),
    lessons: await learnedNotes(db, member.orgId),
  };
  const deps = {
    ladder: solveLadder({ orgId: member.orgId, projectId: id }),
    resolve: planResolver,
    apply: planApplier,
  };
  const solved = await solve(input, deps);
  report(solved);
  if (solved.kind === "ask") {
    const { text, options, limited } = solved;
    return Response.json({ kind: "ask", text, options, limited });
  }
  const { commands, ops, said, differs } = solved;
  if (commands.length === 0) {
    return Response.json({ kind: "done", ops, said, differs, proposed: false });
  }
  try {
    const proposed = await proposeCommand(db, member, id, {
      commands,
      view: body.view,
      said: body.said,
      seen,
      selected,
      source: "phrase",
    });
    // Con una pregunta no se guardó nada: las terminaciones tampoco se ponen.
    if (proposed.kind === "question") {
      const { text, options } = proposed;
      return Response.json({ kind: "ask", text, options, limited: false });
    }
  } catch (error) {
    if (!(error instanceof PlanError) || error.code !== "CANNOT") throw error;
    const near = await solve({ ...input, why: error.message }, { ...deps, ladder: [] });
    if (near.kind !== "ask") throw error;
    return Response.json({ kind: "ask", text: near.text, options: near.options, limited: false });
  }
  return Response.json({ kind: "done", ops, said, differs, proposed: true });
}

function chosen(doc: PlanDoc, ids: readonly string[]): Selected[] {
  const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
  return ids.flatMap((id) => {
    const piece = pieces.get(id);
    return piece ? [{ id, type: piece.type, label: piece.name }] : [];
  });
}

/** Para saber cuánto se resuelve y a qué costo. Sin la frase: es de él. */
function report({ kind, by, limited, spent }: SolveResult): void {
  const models = spent.map(({ model, input_tokens, output_tokens, ms }) => ({
    model,
    input_tokens,
    output_tokens,
    ms,
  }));
  console.info(JSON.stringify({ event: "solved", kind, by, limited, models }));
}
