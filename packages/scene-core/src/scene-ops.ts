import { partNames } from "./finishes.ts";
import { findMaterials, materialOf } from "./materials.ts";
import { SceneOp, type SceneDoc, targetParts } from "./scene.ts";
import type { Solid } from "./types.ts";

export type SceneResult =
  | { readonly ok: true; readonly scene: SceneDoc; readonly inverse: SceneOp[] }
  /** Spanish, plain words: the person reads it. */
  | { readonly ok: false; readonly message: string };

/**
 * Applies the operations in order, all or none. `scene` is never changed. Applying `inverse` to
 * the result gives back the scene as it was.
 */
export function applySceneOps(scene: SceneDoc, ops: readonly SceneOp[]): SceneResult {
  let current = scene;
  const inverse: SceneOp[] = [];
  for (const raw of ops) {
    const parsed = SceneOp.safeParse(raw);
    if (!parsed.success) return no("No entendí ese cambio de la maqueta, así que no lo hice.");
    const step = applyOne(current, parsed.data);
    if (typeof step === "string") return no(step);
    current = step.scene;
    inverse.unshift(step.inverse);
  }
  return { ok: true, scene: current, inverse };
}

const no = (message: string): SceneResult => ({ ok: false, message });

/** The new scene and how to go back, or why not. */
function applyOne(scene: SceneDoc, op: SceneOp): { scene: SceneDoc; inverse: SceneOp } | string {
  switch (op.op) {
    case "finish.set": {
      const { target, finish } = op;
      if (!materialOf(finish.material)) return unknownMaterial(finish.material);
      if (finish.up_to_z !== undefined && finish.up_to_z <= 0) {
        return "La altura de la terminación tiene que ser mayor que cero.";
      }
      const old = own(scene.materials, target);
      return {
        scene: { ...scene, materials: { ...scene.materials, [target]: finish } },
        inverse: old ? { op: "finish.set", target, finish: old } : { op: "finish.clear", target },
      };
    }
    case "finish.clear": {
      const { target } = op;
      const old = own(scene.materials, target);
      if (!old) return "No hay una terminación elegida ahí, así que no hay nada que quitar.";
      return {
        scene: { ...scene, materials: without(scene.materials, target) },
        inverse: { op: "finish.set", target, finish: old },
      };
    }
    case "light.set": {
      const { light } = op;
      const old = own(scene.lights, light.id);
      return {
        scene: { ...scene, lights: { ...scene.lights, [light.id]: light } },
        inverse: old ? { op: "light.set", light: old } : { op: "light.delete", id: light.id },
      };
    }
    case "light.delete": {
      const old = own(scene.lights, op.id);
      if (!old) return "No encontré esa luz en la maqueta.";
      return {
        scene: { ...scene, lights: without(scene.lights, op.id) },
        inverse: { op: "light.set", light: old },
      };
    }
    case "camera.set": {
      const { camera } = op;
      const old = own(scene.cameras, camera.id);
      return {
        scene: { ...scene, cameras: { ...scene.cameras, [camera.id]: camera } },
        inverse: old ? { op: "camera.set", camera: old } : { op: "camera.delete", id: camera.id },
      };
    }
    case "camera.delete": {
      const old = own(scene.cameras, op.id);
      if (!old) return "No encontré esa vista guardada en la maqueta.";
      return {
        scene: { ...scene, cameras: without(scene.cameras, op.id) },
        inverse: { op: "camera.set", camera: old },
      };
    }
    case "prop.set": {
      const { prop } = op;
      const old = own(scene.props, prop.id);
      return {
        scene: { ...scene, props: { ...scene.props, [prop.id]: prop } },
        inverse: old ? { op: "prop.set", prop: old } : { op: "prop.delete", id: prop.id },
      };
    }
    case "prop.delete": {
      const old = own(scene.props, op.id);
      if (!old) return "No encontré ese objeto en la maqueta.";
      return {
        scene: { ...scene, props: without(scene.props, op.id) },
        inverse: { op: "prop.set", prop: old },
      };
    }
  }
}

function unknownMaterial(key: string): string {
  const near = findMaterials(key.replaceAll("_", " "))
    .slice(0, 3)
    .map((k) => materialOf(k)?.name ?? k);
  const hint = near.length > 0 ? ` Lo más parecido es: ${near.join("; ")}.` : "";
  return `No tengo la terminación "${key}" en el muestrario.${hint}`;
}

/** Ids come from outside: `constructor` must not find anything by accident. */
const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

/**
 * Finishes whose piece no longer exists, to ask about them. Spaces are not solids: pass `spaces`
 * with the ids of the plan, or the targets of a space are taken as good.
 */
export function orphansOf(
  scene: SceneDoc,
  solids: readonly Solid[],
  spaces?: Iterable<string>,
): string[] {
  const alive = new Set<string>(spaces).add("*");
  for (const solid of solids) {
    alive.add(solid.entity);
    for (const name of partNames(solid.id)) alive.add(name);
    if (solid.shape.kind === "prism") for (const cut of solid.shape.cuts ?? []) alive.add(cut.id);
  }
  return Object.keys(scene.materials).filter((target) => {
    const { piece, slot = "" } = targetParts(target);
    if (!spaces && ["walls", "floor", "ceiling"].includes(slot)) return false;
    return !alive.has(piece);
  });
}
