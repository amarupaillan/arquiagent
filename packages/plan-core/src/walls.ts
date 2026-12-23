import type { Op, Opening, OpeningPatch, Pt, Wall, WallPatch } from "@arquiagent/ops-schema";
import { Opening as OpeningSchema, Wall as WallSchema } from "@arquiagent/ops-schema";

import { releaseAttached } from "./attach.ts";
import type { Doc } from "./doc.ts";
import { hasId, removeEntity, sortedIds, takeId } from "./doc.ts";
import { fail } from "./errors.ts";
import type { Point } from "./geometry.ts";
import {
  add,
  copyPt,
  dist,
  dot,
  EPS,
  pointSegmentDistance,
  scale,
  sub,
  wallLength,
} from "./geometry.ts";
import { dimensionsReferencing, requireOpening, requireWall } from "./refs.ts";
import { dropServicesOf } from "./services/points.ts";
import { type Ctx, omitUndefined, parseEntity, patched, round } from "./shared.ts";

export type WallEndName = "a" | "b";

interface EndpointRef {
  readonly wallId: string;
  readonly end: WallEndName;
  readonly pt: Point;
}

/** Extremos de todos los muros, en orden determinista (id, luego a antes que b). */
export function endpointList(
  doc: Doc,
  exclude?: (wallId: string, end: WallEndName) => boolean,
): EndpointRef[] {
  const out: EndpointRef[] = [];
  for (const wallId of sortedIds(doc.walls)) {
    const wall = doc.walls[wallId];
    if (wall === undefined) continue;
    for (const end of ["a", "b"] as const) {
      if (exclude?.(wallId, end)) continue;
      out.push({ wallId, end, pt: copyPt(wall[end]) });
    }
  }
  return out;
}

/**
 * Unión de extremos: devuelve el candidato más cercano dentro de `tol`
 * (empate: el primero de la lista) o una copia de `p` si no hay ninguno.
 */
export function snapPoint(p: Point, candidates: readonly EndpointRef[], tol: number): Pt {
  let best: Point | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const d = dist(p, candidate.pt);
    if (d <= tol && d < bestDistance) {
      best = candidate.pt;
      bestDistance = d;
    }
  }
  return copyPt(best ?? p);
}

/**
 * Unión en T (A3: "los cruces en T y en L se resuelven al dibujar"): si `p` queda a
 * menos de `tol` del interior de un muro (no de sus extremos), devuelve su proyección
 * sobre el eje de ese muro. Si no, `undefined`.
 */
export function snapToWallAxis(
  doc: Doc,
  p: Point,
  tol: number,
  skipWall: (wallId: string) => boolean = () => false,
): Pt | undefined {
  let best: Pt | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const id of sortedIds(doc.walls)) {
    const wall = doc.walls[id];
    if (wall === undefined || skipWall(id)) continue;
    const length = wallLength(wall);
    if (length < EPS) continue;
    const d = pointSegmentDistance(p, wall.a, wall.b);
    if (d > tol || d >= bestDistance) continue;
    const t = dot(sub(p, wall.a), sub(wall.b, wall.a)) / (length * length);
    if (t <= 0 || t >= 1) continue;
    best = add(wall.a, scale(sub(wall.b, wall.a), t));
    bestDistance = d;
  }
  return best;
}

/** Extremo de un muro nuevo: unión con un extremo cercano, o si no, unión en T. */
function snapEnd(
  doc: Doc,
  p: Point,
  candidates: readonly EndpointRef[],
  tol: number,
  skipWall?: (wallId: string) => boolean,
): Pt {
  if (candidates.some((candidate) => dist(candidate.pt, p) <= tol)) {
    return snapPoint(p, candidates, tol);
  }
  return snapToWallAxis(doc, p, tol, skipWall) ?? copyPt(p);
}

/** Extremo de otro muro sobre el interior de un muro (unión en T), con su posición relativa `t`. */
interface TJoin {
  readonly wallId: string;
  readonly end: WallEndName;
  readonly t: number;
}

/** Uniones en T de `wallId` con su geometría actual. Se leen antes de mover el muro. */
function tJoins(
  doc: Doc,
  wallId: string,
  tol: number,
  skip: (wallId: string, end: WallEndName) => boolean,
): TJoin[] {
  const wall = requireWall(doc, wallId);
  const length = wallLength(wall);
  if (length < EPS) return [];
  const joins: TJoin[] = [];
  for (const otherId of sortedIds(doc.walls)) {
    if (otherId === wallId) continue;
    const other = requireWall(doc, otherId);
    for (const end of ["a", "b"] as const) {
      if (skip(otherId, end)) continue;
      const point = other[end];
      if (pointSegmentDistance(point, wall.a, wall.b) > tol) continue;
      const t = dot(sub(point, wall.a), sub(wall.b, wall.a)) / (length * length);
      if (t <= 0 || t >= 1) continue;
      joins.push({ wallId: otherId, end, t });
    }
  }
  return joins;
}

/**
 * Recoloca los extremos en T sobre el eje nuevo del muro.
 * - `relative` (wall.move): el punto conserva su posición relativa `t` a lo largo del muro,
 *   así que se mueve con él (un desplazamiento rígido lo traslada igual que al muro).
 * - `projected` (dim.set, un extremo fijo): el punto conserva su posición y se proyecta sobre
 *   el eje nuevo. Si la proyección cae fuera del muro, el extremo no se mueve.
 */
function reattachJoins(
  doc: Doc,
  wallId: string,
  joins: readonly TJoin[],
  mode: "relative" | "projected",
): void {
  const wall = requireWall(doc, wallId);
  const length = wallLength(wall);
  if (length < EPS) return;
  for (const join of joins) {
    const other = requireWall(doc, join.wallId);
    const t =
      mode === "relative"
        ? join.t
        : dot(sub(other[join.end], wall.a), sub(wall.b, wall.a)) / (length * length);
    if (t <= 0 || t >= 1) continue;
    other[join.end] = copyPt(add(wall.a, scale(sub(wall.b, wall.a), t)));
  }
}

/**
 * Comprueba un muro y sus vanos: largo positivo, vanos dentro del muro y sin
 * solaparse. Lanza el error correspondiente.
 */
export function checkWall(doc: Doc, wallId: string): void {
  const wall = requireWall(doc, wallId);
  const length = wallLength(wall);
  if (length < EPS) {
    throw fail("ZERO_LENGTH", `El muro "${wallId}" quedaría de largo cero.`);
  }
  const openings = sortedIds(doc.openings)
    .map((id) => doc.openings[id])
    .filter((opening): opening is Opening => opening !== undefined && opening.wall_id === wallId);
  for (const opening of openings) {
    if (opening.offset + opening.width > length + EPS) {
      throw fail(
        "OPENING_OUT_OF_WALL",
        `El vano "${opening.id}" (desde ${opening.offset} mm, ancho ${opening.width} mm) sale del muro "${wallId}" (largo ${round(length)} mm).`,
      );
    }
  }
  for (let i = 0; i < openings.length; i += 1) {
    for (let j = i + 1; j < openings.length; j += 1) {
      const first = openings[i];
      const second = openings[j];
      if (first === undefined || second === undefined) continue;
      if (overlaps(first, second)) {
        throw fail(
          "OPENING_OVERLAP",
          `Los vanos "${first.id}" y "${second.id}" se solapan en el muro "${wallId}".`,
        );
      }
    }
  }
}

function overlaps(first: Opening, second: Opening): boolean {
  return (
    first.offset < second.offset + second.width - EPS &&
    second.offset < first.offset + first.width - EPS
  );
}

export function wallAdd(ctx: Ctx, op: Extract<Op, { op: "wall.add" }>): void {
  const { doc, tol } = ctx;
  const id = op.id ?? takeId(ctx.doc, "w", doc.walls);
  if (hasId(doc.walls, id)) {
    throw fail("ID_EXISTS", `Ya existe un muro con id "${id}".`);
  }
  // Con id explícito es una restauración exacta: no se aplica unión (ver README).
  const snap = op.id === undefined;
  const candidates = snap ? endpointList(doc) : [];
  const wall: Wall = parseEntity(
    WallSchema,
    {
      id,
      a: snap ? snapEnd(doc, op.a, candidates, tol) : copyPt(op.a),
      b: snap ? snapEnd(doc, op.b, candidates, tol) : copyPt(op.b),
      thickness: op.thickness,
      kind: op.kind ?? "new",
    },
    "muro",
  );
  if (wallLength(wall) < EPS) {
    throw fail(
      "ZERO_LENGTH",
      "El muro quedaría de largo cero: ambos extremos se unen al mismo punto.",
    );
  }
  doc.walls[id] = wall;
}

export function wallDelete(ctx: Ctx, id: string): void {
  const { doc } = ctx;
  requireWall(doc, id);
  // Vanos del muro: una cota que use uno de sus bordes también impide borrar el muro.
  const wallOpenings = sortedIds(doc.openings).filter(
    (openingId) => doc.openings[openingId]?.wall_id === id,
  );
  const users = dimensionsReferencing(
    doc,
    (ref) =>
      (ref.kind === "wall_end" && ref.wall_id === id) ||
      (ref.kind === "opening_edge" && wallOpenings.includes(ref.opening_id)),
  );
  if (users.length > 0) {
    throw fail(
      "REF_IN_USE",
      `No se puede borrar el muro "${id}": lo usan las cotas ${users.join(", ")}.`,
    );
  }
  for (const openingId of wallOpenings) removeEntity(doc, "openings", openingId);
  releaseAttached(doc, id);
  dropServicesOf(ctx, id);
  removeEntity(doc, "walls", id);
}

export function wallMarkDemolish(ctx: Ctx, id: string): void {
  const wall = requireWall(ctx.doc, id);
  wall.kind = "demolish";
}

/**
 * Mueve un muro. Sus vanos viajan (son relativos a `a`). Los extremos de otros
 * muros que coinciden con sus extremos originales (dentro de la tolerancia)
 * se mueven con él. Los nuevos extremos se unen a extremos ajenos cercanos.
 */
export function wallMove(ctx: Ctx, id: string, delta: Point): void {
  const { doc, tol } = ctx;
  const wall = requireWall(doc, id);
  // Un desplazamiento nulo no mueve nada: sin este retorno, la unión colapsaría
  // extremos de muros vecinos que están a menos de la tolerancia.
  if (delta.x === 0 && delta.y === 0) return;
  const oldA = copyPt(wall.a);
  const oldB = copyPt(wall.b);

  const links: Array<{ wallId: string; end: WallEndName; target: WallEndName }> = [];
  for (const otherId of sortedIds(doc.walls)) {
    if (otherId === id) continue;
    const other = requireWall(doc, otherId);
    for (const end of ["a", "b"] as const) {
      const da = dist(other[end], oldA);
      const db = dist(other[end], oldB);
      if (Math.min(da, db) <= tol) {
        links.push({ wallId: otherId, end, target: da <= db ? "a" : "b" });
      }
    }
  }

  const linked = new Set(links.map((link) => `${link.wallId}:${link.end}`));
  // Extremos en T sobre el eje de este muro: se recolocan sobre el eje nuevo (A3: "arrastra los muros conectados").
  const joins = tJoins(doc, id, tol, (wallId, end) => linked.has(`${wallId}:${end}`));
  for (const join of joins) linked.add(`${join.wallId}:${join.end}`);
  const candidates = endpointList(
    doc,
    (wallId, end) => wallId === id || linked.has(`${wallId}:${end}`),
  );
  // Un muro que se mueve con este (por extremo o en T) no es destino de proyección.
  const moving = new Set([id, ...links.map((link) => link.wallId), ...joins.map((j) => j.wallId)]);
  const skipMoving = (wallId: string): boolean => moving.has(wallId);
  const newA = snapEnd(doc, add(oldA, delta), candidates, tol, skipMoving);
  const newB = snapEnd(doc, add(oldB, delta), candidates, tol, skipMoving);
  // Los extremos enlazados se desplazan con el mismo desplazamiento que su extremo
  // del muro (no se fijan a la nueva posición): así se conserva la distancia
  // relativa y mover +d y luego −d devuelve el documento original.
  const dispA = sub(newA, oldA);
  const dispB = sub(newB, oldB);

  wall.a = newA;
  wall.b = newB;
  for (const link of links) {
    const other = requireWall(doc, link.wallId);
    other[link.end] = copyPt(add(other[link.end], link.target === "a" ? dispA : dispB));
  }
  reattachJoins(doc, id, joins, "relative");

  checkWall(doc, id);
  for (const wallId of new Set([...links, ...joins].map((link) => link.wallId))) {
    checkWall(doc, wallId);
  }
}

export function wallSet(ctx: Ctx, id: string, patch: WallPatch): void {
  const { doc } = ctx;
  const current = requireWall(doc, id);
  const next: Wall = parseEntity(WallSchema, { ...patched(current, patch), id }, "muro");
  doc.walls[id] = next;
  checkWall(doc, id);
}

/**
 * Mueve un extremo de un muro a `target`. Lo usa `dim.set`. Arrastra los
 * extremos de otros muros que coincidían con el extremo original.
 */
export function moveEndpoint(ctx: Ctx, wallId: string, end: WallEndName, target: Point): void {
  const { doc, tol } = ctx;
  const wall = requireWall(doc, wallId);
  const old = copyPt(wall[end]);
  const linked: Array<{ wallId: string; end: WallEndName }> = [];
  for (const otherId of sortedIds(doc.walls)) {
    if (otherId === wallId) continue;
    const other = requireWall(doc, otherId);
    for (const otherEnd of ["a", "b"] as const) {
      if (dist(other[otherEnd], old) <= tol) {
        linked.push({ wallId: otherId, end: otherEnd });
      }
    }
  }
  // Uniones en T sobre el eje actual: se leen antes de cambiar el eje.
  const linkedKeys = new Set(linked.map((link) => `${link.wallId}:${link.end}`));
  const joins = tJoins(doc, wallId, tol, (otherId, otherEnd) =>
    linkedKeys.has(`${otherId}:${otherEnd}`),
  );
  wall[end] = copyPt(target);
  for (const link of linked) {
    requireWall(doc, link.wallId)[link.end] = copyPt(target);
  }
  reattachJoins(doc, wallId, joins, "projected");
  checkWall(doc, wallId);
  for (const otherId of new Set([...linked, ...joins].map((link) => link.wallId))) {
    checkWall(doc, otherId);
  }
}

export function openingAdd(ctx: Ctx, op: Extract<Op, { op: "opening.add" }>): void {
  const { doc } = ctx;
  const id = op.id ?? takeId(ctx.doc, "o", doc.openings);
  if (hasId(doc.openings, id)) {
    throw fail("ID_EXISTS", `Ya existe un vano con id "${id}".`);
  }
  requireWall(doc, op.wall_id);
  const opening: Opening = parseEntity(
    OpeningSchema,
    omitUndefined({
      id,
      wall_id: op.wall_id,
      offset: op.offset,
      width: op.width,
      type: op.type,
      swing: op.swing,
      hinge: op.hinge,
      leaf: op.leaf,
      sill: op.sill,
      head: op.head,
      state: op.state,
    }),
    "vano",
  );
  doc.openings[id] = opening;
  checkWall(doc, op.wall_id);
}

export function openingSet(ctx: Ctx, id: string, patch: OpeningPatch): void {
  const { doc } = ctx;
  const current = requireOpening(doc, id);
  const next: Opening = parseEntity(OpeningSchema, { ...patched(current, patch), id }, "vano");
  requireWall(doc, next.wall_id);
  doc.openings[id] = next;
  checkWall(doc, next.wall_id);
}

/** Cambia un vano de lugar, también a otro muro. Conserva su id y todo lo demás. */
export function openingMove(ctx: Ctx, op: Extract<Op, { op: "opening.move" }>): void {
  const { doc } = ctx;
  const opening = requireOpening(doc, op.id);
  requireWall(doc, op.wall_id);
  opening.wall_id = op.wall_id;
  opening.offset = op.offset;
  checkWall(doc, op.wall_id);
}

export function openingDelete(ctx: Ctx, id: string): void {
  const { doc } = ctx;
  requireOpening(doc, id);
  const users = dimensionsReferencing(
    doc,
    (ref) => ref.kind === "opening_edge" && ref.opening_id === id,
  );
  if (users.length > 0) {
    throw fail(
      "REF_IN_USE",
      `No se puede borrar el vano "${id}": lo usan las cotas ${users.join(", ")}.`,
    );
  }
  removeEntity(doc, "openings", id);
}
