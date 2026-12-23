import type { FloorZone, Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { finishName } from "../materials.ts";
import { type Finish, type SceneOp, targetParts } from "../scene.ts";
import { partSaid } from "./parts.ts";

const TYPES = {
  door: "la puerta",
  window: "la ventana",
  pass: "el paso",
  column: "el pilar",
  beam: "la viga",
  duct: "el ducto",
  counter: "el mesón",
  plinth: "el zócalo",
} as const;
const SURFACES: Readonly<Record<string, readonly [one: string, every: string]>> = {
  floor: ["el piso", "el piso"],
  walls: ["los muros", "los muros"],
  ceiling: ["el cielo", "el cielo"],
};

/** Where a finish goes, for a person: "el piso de «Cocina»", "la cubierta de «Mesón»". */
export function placeSaid(plan: PlanDoc, target: string): string {
  const { piece, slot } = targetParts(target);
  const surface = slot === undefined ? undefined : SURFACES[slot];
  if (surface !== undefined) {
    const name = plan.spaces[piece]?.name;
    if (piece === "*") return surface[1];
    return name === undefined ? surface[0] : `${surface[0]} de «${name}»`;
  }
  const [id = "", part] = piece.split("/");
  if (plan.zones?.[id]) return "la zona marcada del piso";
  const owner = pieceSaid(plan, id);
  const named = part === undefined ? undefined : partSaid(part);
  if (part === undefined) return owner;
  return `${named ?? "una parte"} de ${owner}`.replace(/ de el /, " del ");
}

function pieceSaid(plan: PlanDoc, id: string): string {
  const own = plan.equipment[id];
  if (own) return `«${own.label}»`;
  const element = plan.elements[id];
  if (element) return element.label ? `«${element.label}»` : TYPES[element.type];
  const opening = plan.openings[id];
  if (opening) return TYPES[opening.type];
  if (plan.walls[id]) return "ese muro";
  if (plan.soffits[id]) return "la cenefa";
  if (plan.ceilings[id]) return "el cielo";
  return "esa pieza";
}

export const metresSaid = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;

const withHeight = (finish: Finish): string =>
  finish.up_to_z === undefined
    ? finishName(finish)
    : `${finishName(finish)} hasta ${metresSaid(finish.up_to_z)}`;

/**
 * What some changes of finishes do, in one sentence for each finish: it is computed from the change,
 * so what is read is what is drawn. `null`: there is something else among them.
 */
export function finishesSaid(plan: PlanDoc, ops: readonly (Op | SceneOp)[]): string | null {
  const put = new Map<string, { text: string; places: string[] }>();
  const cleared: string[] = [];
  const add = (text: string, place: string): void => {
    const known = put.get(text) ?? { text, places: [] };
    if (!known.places.includes(place)) known.places.push(place);
    put.set(text, known);
  };
  for (const op of ops) {
    if (op.op === "finish.set") add(withHeight(op.finish), placeSaid(plan, op.target));
    else if (op.op === "zone.add") add(withHeight(op.finish), `una zona del piso${sizeOf(op)}`);
    else if (op.op === "finish.clear") cleared.push(placeSaid(plan, op.target));
    else if (op.op === "zone.delete") cleared.push("la zona marcada del piso");
    else return null;
  }
  if (put.size > 0) {
    return [...put.values()].map(({ text, places }) => `${text} en ${listed(places)}.`).join(" ");
  }
  if (cleared.length === 0) return null;
  return `Le saqué la terminación a ${listed([...new Set(cleared)])}.`.replace(/ a el /g, " al ");
}

/** " de 2,00 × 1,50 m", for a zone that is a straight rectangle. */
function sizeOf({ polygon }: Pick<FloorZone, "polygon">): string {
  const [xs, ys] = [polygon.map((p) => p.x), polygon.map((p) => p.y)];
  if (polygon.length !== 4 || new Set(xs).size !== 2 || new Set(ys).size !== 2) return "";
  const side = (values: number[]): string =>
    metresSaid(Math.max(...values) - Math.min(...values)).replace(" m", "");
  return ` de ${side(xs)} × ${side(ys)} m`;
}

export const listed = (items: readonly string[]): string =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} y ${items.at(-1)}` : (items[0] ?? "");
