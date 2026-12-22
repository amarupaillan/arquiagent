import { type Equipment, LIMITS, type Op } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import { apply, type Doc, resolveCommand } from "@arquiagent/plan-core";
import { segmentDistance } from "@arquiagent/scene-core";

import { PLAN_VIEW } from "../plans/run-command.ts";
import type { Product } from "./types.ts";

type Point = Equipment["position"];

/** Al soltar a menos de esto de un muro, la pieza se apoya en él. */
const NEAR_WALL_MM = 400;

export interface Placing {
  /** Id de la pieza nueva. */
  id: string;
  /** Dónde se soltó: el centro de la pieza, en mm del plano. */
  at: Point;
  /** Con un giro puesto a mano la pieza queda donde se soltó, sin buscar muro. */
  rotation?: number | undefined;
}

/**
 * Órdenes que ponen un producto en el plano. Las usan igual la pantalla, para la sombra mientras se
 * arrastra, y el servidor. null: al producto le faltan medidas o no caben en el plano.
 */
export function placeProduct(doc: Doc, product: Product, placing: Placing): Command[] | null {
  const { dims, mount } = product;
  const { min, max } = LIMITS.equipmentSideMm;
  if (!dims || [dims.w, dims.d].some((side) => side < min || side > max)) return null;
  const { id, at, rotation } = placing;
  const place: Extract<Op, { op: "equipment.place" }> = {
    op: "equipment.place",
    id,
    label: labelOf(product),
    // Sin producto de verdad la pieza queda provisional, que es lo que es.
    ...(product.generic ? {} : { catalog_id: product.id }),
    position: { x: Math.round(at.x), y: Math.round(at.y) },
    rotation: rotation ?? 0,
    footprint: { w: dims.w, d: dims.d },
    height: dims.h,
    category: product.category,
    ...(mount ? { mount } : {}),
  };
  const fact = {
    source: product.generic ? "default" : "catalog",
    sure: product.generic ? "assumed" : product.confirmed ? "verified" : "read",
    ...(product.generic ? {} : { ref: product.id }),
  } as const;
  const facts: Op[] = ["footprint", "height"].map((field) => ({
    op: "fact.set",
    key: `${id}.${field}`,
    fact,
  }));
  const ops = [place, ...facts];
  const wall = rotation === undefined && mount !== "ceiling" ? nearestWall(doc, at, dims.d) : null;
  const leaning = wall === null ? null : leanOn(doc, ops, id, wall);
  return [{ verb: "raw", ops: leaning ? [{ ...place, ...leaning }, ...facts] : ops }];
}

/**
 * Dónde queda la pieza apoyada en ese muro. Se calcula sobre una copia porque al soltarla puede estar
 * encima del muro, y así no se puede poner. null: no cabe ahí, y queda donde se soltó.
 */
function leanOn(
  doc: Doc,
  ops: Op[],
  id: string,
  wallId: string,
): Pick<Equipment, "position" | "rotation" | "attach"> | null {
  const dropped = apply(doc, ops);
  if (!dropped.ok) return null;
  const target = { kind: "wall", wall_id: wallId } as const;
  const snapped = resolveCommand(dropped.value, { verb: "snap_to", id, target }, PLAN_VIEW);
  if (snapped.kind !== "ops") return null;
  const placed = apply(dropped.value, snapped.ops);
  const piece = placed.ok ? placed.value.equipment[id] : undefined;
  return piece
    ? { position: piece.position, rotation: piece.rotation, attach: piece.attach }
    : null;
}

/** Empieza por lo que es: con esa palabra la maqueta elige la forma con que se dibuja. */
export function labelOf({ name, category, brand, model, generic }: Product): string {
  if (generic) return name;
  const rest = [brand, model].filter(Boolean).join(" ") || name;
  const label = rest.toLowerCase().startsWith(category) ? rest : `${category} ${rest}`;
  return (label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 120).trim();
}

/** Lo que se dice en la conversación al ponerlo. */
export const placedText = (product: Product): string => `Puse: ${labelOf(product)}`;

function nearestWall(doc: Doc, at: Point, depth: number): string | null {
  let best: { id: string; gap: number } | null = null;
  for (const wall of Object.values(doc.walls)) {
    const gap = segmentDistance(at, wall.a, wall.b) - wall.thickness / 2 - depth / 2;
    if (gap <= NEAR_WALL_MM && (best === null || gap < best.gap)) best = { id: wall.id, gap };
  }
  return best?.id ?? null;
}
