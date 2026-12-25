import type { Equipment } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { classifyEquipment, type EquipmentKind } from "@arquiagent/plan-core";

import { equipmentSolids } from "../equipment.ts";
import { resolveFinish } from "../finishes.ts";
import { finishName } from "../materials.ts";
import { sceneOf } from "../plan-scene.ts";
import type { SceneDoc } from "../scene.ts";
import type { FaceName, Shape, Solid } from "../types.ts";

/** One part of something made in the workshop, on the axes of the piece. */
export interface ComponentPart {
  readonly id: string;
  /** Spanish, as the workshop calls it. Equal parts share it. */
  readonly name: string;
  /** x to the right, y to the front, z up from the lowest point; the middle of the piece is 0, 0. */
  readonly shape: Shape;
  /** With "≈", nobody chose it. */
  readonly material: string;
  /** Somebody said these measures. If not, they are the ones the model is drawn with. */
  readonly confirmed: boolean;
}

/** Something of our own that is made to measure. */
export interface Component {
  readonly id: string;
  readonly name: string;
  readonly size: { readonly w: number; readonly d: number; readonly h: number };
  /** Over the floor, when it does not stand on it. */
  readonly base_z?: number;
  /** Nobody said that height. */
  readonly base_assumed?: boolean;
  readonly parts: readonly ComponentPart[];
  /** What is needed before making it. Empty: it can be made. */
  readonly missing: readonly string[];
}

/** What is made in the workshop. All the rest is bought. */
const OWN: ReadonlySet<EquipmentKind> = new Set(["counter", "wall_shelf", "shelving"]);

/** Of our own: a counter, a table or a shelf that does not come from a catalogue. */
export const isOwn = (eq: Equipment): boolean =>
  eq.catalog_id === undefined &&
  eq.state !== "existing" &&
  eq.state !== "demolish" &&
  OWN.has(classifyEquipment(eq));

export const ownPieces = (plan: PlanDoc): Equipment[] =>
  Object.values(plan.equipment)
    .filter(isOwn)
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));

const PARTS: Readonly<Record<string, string>> = {
  top: "Cubierta",
  apron_front: "Faldón delantero",
  apron_back: "Faldón trasero",
  splashback: "Respaldo",
  shelf: "Repisa",
  leg: "Pata",
  legs: "Patas",
  pot: "Macetero",
  foliage: "Hojas",
  plinth: "Panel de base",
  bracket: "Escuadra",
  lip: "Borde delantero",
  rail: "Riel de muro",
  back_lip: "Borde trasero",
  post: "Parante",
};

/** The looks of the model only say what it is painted with: steel, and nobody has said which. */
const MATERIALS: Readonly<Record<string, string>> = {
  counter: "≈ Acero inoxidable",
  steel: "≈ Acero inoxidable",
  steel_dark: "≈ Acero inoxidable",
};

const FACES: readonly FaceName[] = ["top", "left", "right", "start", "end", "side", "bottom"];

/** What the person chose for a part in the plan, face by face. */
function chosenFor(scene: SceneDoc, solid: Solid): string | undefined {
  const names = FACES.flatMap((face) => {
    const { finish, material, assumed } = resolveFinish(scene, solid, face);
    // A finish of the plan, or the material that part of the piece was given.
    return finish !== undefined ? [finishName(finish)] : assumed ? [] : [material.name];
  });
  return names.length === 0 ? undefined : [...new Set(names)].join(" y ");
}

/**
 * The parts of a piece. THE place to plug in the editable parts (docs/partes/cortes-elevaciones.md): the
 * drawings, the list and the files only know `Component`.
 *
 * They come from the shapes of the model, with the parts that were changed one by one. Those shapes are
 * drawn to be recognised and not measured: that is why none of them is confirmed.
 */
export function componentOf(plan: PlanDoc, id: string): Component | undefined {
  const eq = Object.hasOwn(plan.equipment, id) ? plan.equipment[id] : undefined;
  if (eq === undefined || !isOwn(eq)) return undefined;
  const { solids, assumed } = equipmentSolids({
    ...eq,
    position: { x: 0, y: 0 },
    rotation: 0,
    base_z: 0,
  });
  const scene = sceneOf(plan);
  const chosen = solids.map((solid) => chosenFor(scene, solid));
  const parts = solids.map((solid, i): ComponentPart => {
    const name = solid.id.slice(eq.id.length + 1);
    return {
      id: name,
      name: PARTS[name.replace(/_\d+$/, "")] ?? "Pieza",
      shape: solid.shape,
      material: chosen[i] ?? MATERIALS[solid.look] ?? "Por confirmar",
      confirmed: false,
    };
  });
  const guess = (field: string): boolean =>
    Object.hasOwn(plan.facts, `${id}.${field}`) && plan.facts[`${id}.${field}`]?.sure === "assumed";
  const noHeight = assumed.includes("height") || guess("height");
  const highest = Math.max(
    ...parts
      .filter((p) => p.id !== "splashback")
      .map((p) => (p.shape.kind === "prism" ? p.shape.z1 : 0)),
  );
  return {
    id,
    name: eq.label,
    size: { w: eq.footprint.w, d: eq.footprint.d, h: eq.height ?? highest },
    ...(eq.base_z === undefined || eq.base_z === 0
      ? {}
      : { base_z: eq.base_z, base_assumed: guess("base_z") }),
    parts,
    missing: [
      ...(noHeight ? ["el alto"] : []),
      ...(guess("base_z") ? ["a qué altura va"] : []),
      ...(guess("footprint") ? ["el ancho y el fondo"] : []),
      ...(parts.some((p) => !p.confirmed) ? ["las medidas de las piezas marcadas con ≈"] : []),
      chosen.every((name) => name !== undefined)
        ? "el espesor del material"
        : "el material y su espesor",
    ],
  };
}
