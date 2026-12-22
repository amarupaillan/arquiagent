import type { Dimension, Ref } from "@arquiagent/ops-schema";
import { Dimension as DimensionSchema } from "@arquiagent/ops-schema";

import { placeEquipment, settleAttachments } from "./attach.ts";
import type { Doc } from "./doc.ts";
import { hasId, removeEntity, takeId } from "./doc.ts";
import { fail } from "./errors.ts";
import type { Point } from "./geometry.ts";
import { add, dist, EPS, scale, sub, unit } from "./geometry.ts";
import { DEFAULT_DIMENSION_OFFSET_MM } from "./defaults.ts";
import { requireEquipment, requireWall, resolveRef } from "./refs.ts";
import { type Ctx, omitUndefined, parseEntity, round } from "./shared.ts";
import { moveEndpoint } from "./walls.ts";

export function dimensionAdd(
  ctx: Ctx,
  op: { id?: string; from: Ref; to: Ref; offset?: number; value_override?: number },
): void {
  const { doc } = ctx;
  const id = op.id ?? takeId(doc, "d", doc.dimensions);
  if (hasId(doc.dimensions, id)) {
    throw fail("ID_EXISTS", `Ya existe una cota con id "${id}".`);
  }
  const from = resolveRef(doc, op.from);
  const to = resolveRef(doc, op.to);
  if (dist(from, to) < EPS) {
    throw fail(
      "DIM_DEGENERATE",
      "La cota no tiene dirección: ambas referencias apuntan al mismo punto.",
    );
  }
  doc.dimensions[id] = parseEntity(
    DimensionSchema,
    omitUndefined({
      id,
      from_ref: op.from,
      to_ref: op.to,
      offset: op.offset ?? DEFAULT_DIMENSION_OFFSET_MM,
      value_override: op.value_override,
    }),
    "cota",
  );
}

/**
 * Cambia la distancia real entre `from` y `to` a `value` (mm) moviendo la
 * geometría dependiente según `anchor`:
 * - `from`: `from` queda fijo; se mueve `to` a lo largo de la línea from→to.
 * - `to`: `to` queda fijo; se mueve `from`.
 * - `center`: el punto medio queda fijo; se mueven ambos, la mitad cada uno.
 * Solo se mueven referencias `wall_end` (con sus extremos conectados) y
 * `equipment` (su centro). `point` y `opening_edge` son fijas: si el anclaje
 * exige moverlas, falla con DIM_REF_FIXED.
 */
export function dimensionSet(
  ctx: Ctx,
  id: string,
  value: number,
  anchor: "from" | "to" | "center",
): void {
  const { doc } = ctx;
  const dimension = requireDimension(doc, id);
  const pf = resolveRef(doc, dimension.from_ref);
  const pt = resolveRef(doc, dimension.to_ref);
  const current = dist(pf, pt);
  if (current < EPS) {
    throw fail("DIM_DEGENERATE", `La cota "${id}" no tiene dirección: sus referencias coinciden.`);
  }
  // Mismo valor que ya tiene: no mover nada (con extremos unidos, moverlos fallaría).
  if (Math.abs(current - value) < EPS) return;
  const direction = unit(sub(pt, pf));

  if (anchor === "from") {
    moveRef(ctx, dimension.to_ref, add(pf, scale(direction, value)));
  } else if (anchor === "to") {
    moveRef(ctx, dimension.from_ref, sub(pt, scale(direction, value)));
  } else {
    const half = (value - current) / 2;
    moveRef(ctx, dimension.from_ref, sub(pf, scale(direction, half)));
    moveRef(ctx, dimension.to_ref, add(pt, scale(direction, half)));
  }

  // Postcondición: si los extremos estaban unidos, arrastrar uno arrastra al otro
  // y la cota no cierra. Se comprueba la distancia real tras mover.
  const achieved = dist(resolveRef(doc, dimension.from_ref), resolveRef(doc, dimension.to_ref));
  if (Math.abs(achieved - value) > EPS) {
    throw fail(
      "DIM_CANNOT_CLOSE",
      `La cota "${id}" no puede quedar en ${round(value)} mm: quedaría en ${round(achieved)} mm, porque sus extremos están unidos (a menos de la tolerancia) y se arrastran juntos.`,
    );
  }
}

function moveRef(ctx: Ctx, ref: Ref, target: Point): void {
  switch (ref.kind) {
    case "wall_end":
      requireWall(ctx.doc, ref.wall_id);
      moveEndpoint(ctx, ref.wall_id, ref.end, target);
      return;
    case "equipment":
      // Primero lo que ya se movió con sus muros; después, este equipo y lo que va apoyado en él.
      settleAttachments(ctx);
      placeEquipment(ctx, requireEquipment(ctx.doc, ref.equipment_id), target);
      return;
    default:
      throw fail(
        "DIM_REF_FIXED",
        `La referencia de tipo ${ref.kind} no se puede mover con dim.set; use otro anclaje o mueva el objeto.`,
      );
  }
}

export function dimensionDelete(ctx: Ctx, id: string): void {
  requireDimension(ctx.doc, id);
  removeEntity(ctx.doc, "dimensions", id);
}

export function requireDimension(doc: Doc, id: string): Dimension {
  if (!hasId(doc.dimensions, id)) {
    throw fail("NOT_FOUND", `No existe la cota "${id}".`);
  }
  const dimension = doc.dimensions[id];
  if (dimension === undefined) throw fail("NOT_FOUND", `No existe la cota "${id}".`);
  return dimension;
}
