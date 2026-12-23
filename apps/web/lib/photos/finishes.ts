import type { PlanDoc } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import {
  finishMaterial,
  finishName,
  normalFinish,
  type SceneDoc,
  targetParts,
  zonesOf,
} from "@arquiagent/scene-core";

import { describePiece } from "../../components/plan/pieces";

const SURFACES: Record<string, string> = { walls: "Muros", floor: "Piso", ceiling: "Cielo" };

/** Las terminaciones que se eligieron para una foto, en palabras. Lo demás salió como viene. */
export function finishesIn(plan: Doc, scene: SceneDoc): Array<{ where: string; what: string }> {
  const chosen = Object.entries(scene.materials).flatMap(([target, saved]) => {
    const finish = normalFinish(saved);
    if (!finishMaterial(finish)) return [];
    const { piece, slot } = targetParts(target);
    const surface = slot ? SURFACES[slot] : undefined;
    const id = piece.split("/")[0] ?? piece;
    const everywhere = id === "*" || id.startsWith("room:");
    const owner = Object.hasOwn(plan.spaces, id)
      ? plan.spaces[id]?.name
      : describePiece(plan, id)?.name;
    // Una terminación de algo que ya no estaba en el plano no se ve en la foto.
    if (!owner && !everywhere) return [];
    const where = [surface, owner].filter(Boolean).join(" · ");
    return where ? [{ where, what: finishName(finish) }] : [];
  });
  const zones = zonesOf(plan as unknown as PlanDoc).map(({ finish }) => ({
    where: "Zona del piso",
    what: finishName(finish),
  }));
  return [...chosen, ...zones];
}
