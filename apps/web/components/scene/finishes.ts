import type { PlanDoc } from "@arquiagent/plan-contract";
import { docsEqual } from "@arquiagent/plan-core";
import { applySceneOps, emptyScene, SceneDoc, type SceneOp } from "@arquiagent/scene-core";
import { useEffect, useState } from "react";

/** Las terminaciones se guardan en este equipo hasta que la base tenga dónde. */
export const keyOf = (planId: string): string => `maqueta:${planId}`;

/** Lo guardado. null: no hay nada, o no se puede leer. */
export function savedScene(planId: string): SceneDoc | null {
  try {
    const text = window.localStorage.getItem(keyOf(planId));
    if (text === null) return null;
    // Lo mismo escrito es el mismo objeto: así nadie vuelve a dibujar por nada.
    if (last?.planId === planId && last.text === text) return last.scene;
    const read = SceneDoc.safeParse(JSON.parse(text));
    if (!read.success) return null;
    last = { planId, text, scene: read.data };
    return read.data;
  } catch {
    return null;
  }
}
let last: { planId: string; text: string; scene: SceneDoc } | null = null;

/** false: no se pudo guardar. Se ve igual; solo que no queda para la próxima vez. */
export function saveScene(planId: string, scene: SceneDoc): boolean {
  try {
    const text = JSON.stringify(scene);
    window.localStorage.setItem(keyOf(planId), text);
    last = { planId, text, scene };
    // El navegador solo les avisa a las otras pestañas: Propiedades y la maqueta están en la misma.
    window.dispatchEvent(Object.assign(new Event("storage"), { key: keyOf(planId) }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Las terminaciones de un plano, al día. Propiedades y la confirmación del render las leen solo por
 * aquí: cuando vayan en el plano, cambia esto y nada más.
 */
export function useFinishes(planId: string): SceneDoc {
  const [scene, setScene] = useState(() => savedScene(planId) ?? emptyScene(planId));
  useEffect(() => {
    const follow = (event: Event): void => {
      if ((event as StorageEvent).key === keyOf(planId)) {
        setScene(savedScene(planId) ?? emptyScene(planId));
      }
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [planId]);
  return scene;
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

type Put = { ok: true; inverse: readonly SceneOp[] } | { ok: false; message: string };

/** Pone o saca terminaciones sin la maqueta abierta. */
export function putFinish(planId: string, ops: readonly SceneOp[]): Put {
  const result = applySceneOps(savedScene(planId) ?? emptyScene(planId), ops);
  if (!result.ok) return result;
  return saveScene(planId, result.scene)
    ? { ok: true, inverse: result.inverse }
    : { ok: false, message: "Este equipo no pudo guardar la terminación. No quedó puesta." };
}

export const takeFinish = (planId: string, step: Step): void => {
  const scene = savedScene(planId);
  if (scene) saveScene(planId, takeBack(scene, step));
};
