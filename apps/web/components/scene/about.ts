import type { Doc } from "@arquiagent/plan-core";
import { type SceneAnswer, targetParts } from "@arquiagent/scene-core";

import { describePiece } from "../plan/pieces";

/**
 * De qué pieza es la pregunta, para decirlo delante de ella: con la campana elegida, "el lavaplatos es
 * gris" pregunta por el lavaplatos. null: es de una superficie, o de más de una pieza.
 */
export function askedPiece(plan: Doc, answer: SceneAnswer): string | null {
  if (answer.kind !== "question") return null;
  const ids = new Set(
    answer.options
      .flatMap((option) => option.ops)
      .map((op) => ("target" in op ? targetParts(op.target).piece : null)),
  );
  const [id] = ids;
  if (ids.size !== 1 || id === null || id === undefined) return null;
  const piece = describePiece(plan, id);
  return piece && (piece.kind === "equipment" || piece.kind === "element") ? piece.name : null;
}
