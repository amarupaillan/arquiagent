import type { PlanDoc } from "@arquiagent/plan-contract";
import { docsEqual } from "@arquiagent/plan-core";
import { applySceneOps, emptyScene, SceneDoc, type SceneOp } from "@arquiagent/scene-core";
import { z } from "zod";

/** Las terminaciones se guardan en este equipo hasta que la base tenga dónde. */
export const keyOf = (planId: string): string => `maqueta:${planId}`;

/** Lo guardado. null: no hay nada, o no se puede leer. */
export function savedScene(planId: string): SceneDoc | null {
  try {
    const text = window.localStorage.getItem(keyOf(planId));
    const read = text === null ? null : SceneDoc.safeParse(JSON.parse(text));
    return read?.success ? read.data : null;
  } catch {
    return null;
  }
}

/** false: no se pudo guardar. Se ve igual; solo que no queda para la próxima vez. */
export function saveScene(planId: string, scene: SceneDoc): boolean {
  try {
    window.localStorage.setItem(keyOf(planId), JSON.stringify(scene));
    return true;
  } catch {
    return false;
  }
}

const historyKeyOf = (planId: string): string => `${keyOf(planId)}:versiones`;
const History = z.record(z.string(), SceneDoc);

/** Lo guardado de cada versión, como texto: así se nota si cambió. null: nada, o no se puede leer. */
export function savedHistory(planId: string): string | null {
  try {
    return window.localStorage.getItem(historyKeyOf(planId));
  } catch {
    return null;
  }
}

function readHistory(text: string | null): Record<string, SceneDoc> {
  try {
    const read = text === null ? null : History.safeParse(JSON.parse(text));
    return read?.success ? read.data : {};
  } catch {
    return {};
  }
}

/** Recuerda con qué terminaciones quedó esta versión, para compararla después con otra. */
export function recordScene(planId: string, revision: string, scene: SceneDoc): void {
  const history = readHistory(savedHistory(planId));
  try {
    window.localStorage.setItem(
      historyKeyOf(planId),
      JSON.stringify({ ...history, [revision]: scene }),
    );
  } catch {
    // Sin lugar para guardar, la comparación dice que no sabe los materiales.
  }
}

/** Lo mismo, con las que hay puestas ahora. */
export const recordSaved = (planId: string, revision: string): void =>
  recordScene(planId, revision, savedScene(planId) ?? emptyScene(planId));

/** Las que tenía una versión. null: no se guardaron en este equipo, y no se supone cuáles eran. */
export function sceneAt(
  history: string | null,
  versions: ReadonlyArray<{ id: string; seq: number }>,
  seq: number,
): SceneDoc | null {
  const saved = readHistory(history);
  const known = versions.find((item) => item.seq === seq && Object.hasOwn(saved, item.id));
  return known ? (saved[known.id] ?? null) : null;
}

interface Place {
  plan: PlanDoc;
  proposal: PlanDoc | null;
}
/** Una terminación puesta: cómo se saca, y qué plano había. */
export interface Step extends Place {
  inverse: readonly SceneOp[];
}

const same = (a: PlanDoc | null, b: PlanDoc | null): boolean =>
  a === b || (a !== null && b !== null && docsEqual(a, b));

/**
 * ¿Lo último que hizo fue poner esa terminación? Si después cambió el plano, "Deshacer" es del plano.
 * Compara lo dibujado: el mismo plano llega del servidor como otro objeto cada vez.
 */
export const isLast = (step: Step | undefined, now: Place): step is Step =>
  step !== undefined && same(step.plan, now.plan) && same(step.proposal, now.proposal);

/** Saca solo lo que puso ese paso: lo que se haya puesto desde otra pestaña se queda. */
export function takeBack(scene: SceneDoc, step: Step): SceneDoc {
  const result = applySceneOps(scene, step.inverse);
  return result.ok ? result.scene : scene;
}
