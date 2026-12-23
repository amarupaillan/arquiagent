import type { Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { targetParts } from "@arquiagent/scene-core";

import type { Product } from "./types.ts";

/**
 * "Certificado de marca": el 3D es el del fabricante, y ni su forma ni sus materiales se cambian. El
 * único lugar que lo decide. Mientras la librería no trae la etiqueta, es todo producto con marca que
 * muestra su propio archivo 3D.
 */
export const isLocked = (product: Pick<Product, "brand" | "generic" | "model3d">): boolean =>
  !product.generic && product.brand !== null && product.model3d?.ready === true;

export interface LockedPiece {
  /** Pieza del plano. */
  id: string;
  label: string;
  brand: string;
}

/** La pieza del plano sobre la que cae una terminación, si es un equipo. */
const equipmentOf = (op: Op): string | null =>
  op.op === "finish.set" ? (targetParts(op.target).piece.split("/")[0] ?? null) : null;

type Dressed = Pick<PlanDoc, "equipment" | "finishes">;

/** Lo que una pieza tiene puesto, ella o una parte suya. */
const wornBy = (plan: Dressed, id: string): string =>
  JSON.stringify(
    Object.entries(plan.finishes ?? {})
      .filter(([key]) => key === id || key.startsWith(`${id}/`))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/**
 * Piezas de la librería que quedan con una terminación que antes no tenían así. Se mira cómo queda el
 * plano, y no las órdenes: también se llega poniendo el producto en una pieza que ya era de cobre.
 */
export const newlyDressed = (before: Dressed, after: Dressed): PlanDoc["equipment"][string][] =>
  Object.values(after.equipment).filter((piece) => {
    const worn = wornBy(after, piece.id);
    if (piece.catalog_id === undefined || worn === "[]") return false;
    const same = before.equipment[piece.id]?.catalog_id === piece.catalog_id;
    return !same || worn !== wornBy(before, piece.id);
  });

/** Cómo se nombra una pieza bloqueada, o null si ese producto se puede cambiar. */
export const lockedPiece = (
  piece: PlanDoc["equipment"][string] | undefined,
  products: readonly Product[],
): LockedPiece | null => {
  const product = products.find((item) => item.id === piece?.catalog_id);
  if (!piece || !product || !isLocked(product)) return null;
  return { id: piece.id, label: piece.label, brand: product.brand ?? "" };
};

/** La primera pieza bloqueada a la que estos cambios le ponen una terminación. */
export function lockedIn(
  plan: Pick<PlanDoc, "equipment">,
  ops: readonly Op[],
  products: readonly Product[],
): LockedPiece | null {
  for (const op of ops) {
    const id = equipmentOf(op);
    const locked = id === null ? null : lockedPiece(plan.equipment[id], products);
    if (locked) return locked;
  }
  return null;
}

export const lockedText = ({ label, brand }: LockedPiece): string =>
  `«${label}» es un equipo de marca (${brand}) y viene bloqueado: no le puedo cambiar el material. Puedo cambiarlo por otro modelo o hacer una copia propia, dibujada con sus medidas.`;

/**
 * Piezas que se ven con su propio archivo 3D y a las que se les quiere cambiar solo una parte. El
 * archivo viene de una pieza: no se sabe cuál es la cubierta.
 */
export function wholeOnly(
  plan: Pick<PlanDoc, "equipment">,
  ops: readonly Op[],
  products: readonly Product[],
): { label: string; ops: Op[] } | null {
  let label: string | null = null;
  const whole = ops.map((op): Op => {
    const id = equipmentOf(op);
    const piece = id === null ? undefined : plan.equipment[id];
    if (op.op !== "finish.set" || !piece || op.target === piece.id) return op;
    const product = products.find((item) => item.id === piece.catalog_id);
    if (!product?.model3d?.ready) return op;
    label = piece.label;
    return { ...op, target: piece.id };
  });
  if (label === null) return null;
  const once = new Map(whole.map((op) => [JSON.stringify(op), op]));
  return { label, ops: [...once.values()] };
}

/**
 * Cambia la pieza de marca por una copia propia: la misma medida y el mismo lugar, dibujada por la app
 * y sin el archivo del fabricante. Los cambios que se pedían quedan en la copia.
 */
export function ownCopy(plan: Doc, id: string, ops: readonly Op[], copy: string): Op[] {
  const piece = plan.equipment[id];
  if (!piece) return [];
  const { label, position, rotation, footprint, height, base_z, mount, category, state } = piece;
  const same = { position, rotation, footprint, height, base_z, mount, category, state };
  const { attach, build } = piece;
  // Lo que no tiene no viaja: una orden no lleva campos vacíos.
  const known = Object.fromEntries(
    Object.entries({ ...same, attach, build }).filter(([, value]) => value !== undefined),
  ) as typeof same;
  const moved = ops.flatMap((op): Op[] => {
    if (op.op !== "finish.set" && op.op !== "finish.clear") return [op];
    if (op.target !== id && !op.target.startsWith(`${id}/`)) return [op];
    // La copia parte sin terminaciones: no hay nada que sacarle.
    if (op.op === "finish.clear") return [];
    return [{ ...op, target: `${copy}${op.target.slice(id.length)}` }];
  });
  return [
    { op: "equipment.remove", id },
    { op: "equipment.place", ...known, id: copy, label: `${label.slice(0, 100)} (copia)` },
    ...moved,
  ];
}
