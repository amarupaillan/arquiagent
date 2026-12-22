import type { Doc } from "@arquiagent/plan-core";
import { materialOf, type SceneDoc, targetParts } from "@arquiagent/scene-core";

import { describePiece } from "../../components/plan/pieces";

const SURFACES: Record<string, string> = { walls: "Muros", floor: "Piso", ceiling: "Cielo" };

/** Las terminaciones que se eligieron para una foto, en palabras. Lo demás salió como viene. */
export function finishesIn(plan: Doc, scene: SceneDoc): Array<{ where: string; what: string }> {
  return Object.entries(scene.materials).flatMap(([target, finish]) => {
    const material = materialOf(finish.material);
    if (!material) return [];
    const { piece, slot } = targetParts(target);
    const surface = slot ? SURFACES[slot] : undefined;
    const id = piece.split("/")[0] ?? piece;
    const owner = Object.hasOwn(plan.spaces, id)
      ? plan.spaces[id]?.name
      : describePiece(plan, id)?.name;
    // Una terminación de algo que ya no estaba en el plano no se ve en la foto.
    const where = [surface, owner].filter(Boolean).join(" · ");
    return where ? [{ where, what: material.name }] : [];
  });
}
