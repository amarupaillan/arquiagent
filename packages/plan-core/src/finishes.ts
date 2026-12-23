import type { Finish, Op } from "@arquiagent/ops-schema";
import { FloorZone as FloorZoneSchema } from "@arquiagent/ops-schema";

import { type Doc, ENTITY_COLLECTIONS, hasId, holdsId, retireId, takeId } from "./doc.ts";
import { fail } from "./errors.ts";
import { type Ctx, omitUndefined, parseEntity } from "./shared.ts";

/** Pieza de la que habla el destino de una terminación: "e2/shelf" y "e2:top" son de "e2". */
export function finishPiece(target: string): string {
  const [, piece = target] =
    /^(.+):(?:left|right|top|bottom|start|end|reveal|side|walls|floor|ceiling)$/s.exec(target) ??
    [];
  return piece.split("/")[0] ?? piece;
}

/** Lo que deja una pieza sin las terminaciones que le pusieron. */
export const clearFinishes = (doc: Doc, id: string): Op[] =>
  Object.keys(doc.finishes ?? {})
    .filter((target) => finishPiece(target) === id)
    .map((target): Op => ({ op: "finish.clear", target }));

/** Todos los recintos, uno sin nombre (`room:<muros>`) y el piso provisorio no son piezas del plano. */
const isDerived = (piece: string): boolean =>
  piece === "*" || piece === "level" || piece.startsWith("room:");

const inPlan = (doc: Doc, piece: string): boolean =>
  ENTITY_COLLECTIONS.some((collection) => holdsId(doc, collection, piece));

export function finishSet({ doc }: Ctx, target: string, finish: Finish): void {
  const zone = doc.zones && hasId(doc.zones, target) ? doc.zones[target] : undefined;
  if (zone) {
    zone.finish = structuredClone(finish);
    return;
  }
  const piece = finishPiece(target);
  if (!isDerived(piece) && !inPlan(doc, piece)) {
    throw fail("NOT_FOUND", "La pieza de esa terminación ya no está en el plano.");
  }
  doc.finishes = { ...doc.finishes, [target]: structuredClone(finish) };
}

export function finishClear({ doc }: Ctx, target: string): void {
  if (!doc.finishes || !Object.hasOwn(doc.finishes, target)) {
    throw fail("NOT_FOUND", "Ahí no hay una terminación elegida.");
  }
  drop(doc, "finishes", target);
}

export function zoneAdd({ doc }: Ctx, op: Extract<Op, { op: "zone.add" }>): void {
  const zones = doc.zones ?? {};
  const id = op.id ?? takeId(doc, "z", zones);
  if (hasId(zones, id)) throw fail("ID_EXISTS", `Ya existe una zona con id "${id}".`);
  if (!isConvex(op.polygon)) {
    throw fail("INVALID_ENTITY", "La zona del piso tiene que ser una figura simple, sin entradas.");
  }
  const zone = omitUndefined({ id, polygon: op.polygon, finish: op.finish });
  doc.zones = { ...zones, [id]: parseEntity(FloorZoneSchema, zone, "zona") };
}

export function zoneDelete({ doc }: Ctx, id: string): void {
  if (!doc.zones || !hasId(doc.zones, id)) {
    throw fail("NOT_FOUND", "Esa zona del piso ya no está.");
  }
  drop(doc, "zones", id);
  retireId(doc, "z", id);
}

/** Lo que se borra se lleva sus terminaciones. */
export function dropFinishesOf(doc: Doc, id: string): void {
  for (const target of Object.keys(doc.finishes ?? {})) {
    if (finishPiece(target) === id) drop(doc, "finishes", target);
  }
}

/** Vacía, la colección se va: el plano queda igual que antes de elegir la primera. */
function drop(doc: Doc, collection: "finishes" | "zones", key: string): void {
  const record = doc[collection];
  if (!record) return;
  delete record[key];
  if (Object.keys(record).length === 0) delete doc[collection];
}

function isConvex(polygon: readonly { x: number; y: number }[]): boolean {
  let turn = 0;
  let area = 0;
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length] ?? a;
    const c = polygon[(i + 2) % polygon.length] ?? a;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    area += a.x * b.y - b.x * a.y;
    if (Math.abs(cross) < 1e-6) continue;
    if (turn !== 0 && Math.sign(cross) !== turn) return false;
    turn = Math.sign(cross);
  }
  // Dar dos vueltas también gira siempre al mismo lado, pero con pocos vértices no pasa sin cruzarse.
  return turn !== 0 && Math.abs(area) > 1;
}
