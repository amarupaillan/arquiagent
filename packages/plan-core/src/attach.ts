import type { Attach, Equipment, Soffit, Wall } from "@arquiagent/ops-schema";
import { LIMITS } from "@arquiagent/ops-schema";

import { type Doc, hasId, sortedIds } from "./doc.ts";
import {
  add,
  addRotation,
  centroid,
  clean,
  cleanPt,
  cross,
  dist,
  dot,
  EPS,
  equipmentPolygon,
  leftNormal,
  normalDeg,
  type Point,
  rotateVec,
  scale,
  sub,
  unit,
  wallLength,
} from "./geometry.ts";
import type { Ctx } from "./shared.ts";

/** Lo que importa de un muro para lo que está apoyado en él. */
export type WallShape = Pick<Wall, "a" | "b" | "thickness">;

/** Cara de un muro: un punto en ella, la dirección del muro y la normal que se aleja de él. */
export interface Face {
  point: Point;
  dir: Point;
  normal: Point;
}

/** Cara del muro del lado en que está `p`. */
export function faceToward(wall: WallShape, p: Point): Face {
  const dir = unit(sub(wall.b, wall.a));
  const left = leftNormal(dir);
  const normal = dot(sub(p, wall.a), left) < 0 ? scale(left, -1) : left;
  return { point: add(wall.a, scale(normal, wall.thickness / 2)), dir, normal };
}

/** Distancia libre de una cara a la pieza. Negativa: la pieza se mete en el muro. */
export const clearance = (face: Face, points: readonly Point[]): number =>
  Math.min(...points.map((p) => dot(sub(p, face.point), face.normal)));

export function wallShapes(doc: Doc): Map<string, WallShape> {
  return new Map(
    Object.values(doc.walls).map((wall) => [
      wall.id,
      { a: { ...wall.a }, b: { ...wall.b }, thickness: wall.thickness },
    ]),
  );
}

/** Movimiento rígido: gira `deg` en torno a `from` y lleva `from` a `to`. */
interface Motion {
  from: Point;
  to: Point;
  deg: number;
}

const still = (motion: Motion): boolean =>
  Math.abs(motion.deg) < 1e-9 && dist(motion.from, motion.to) < 1e-9;

function movePoint(p: Point, motion: Motion): { x: number; y: number } {
  // Sin giro se suma el desplazamiento: los números quedan exactos.
  if (Math.abs(motion.deg) < 1e-9) return cleanPt(add(p, sub(motion.to, motion.from)));
  return cleanPt(add(motion.to, rotateVec(sub(p, motion.from), motion.deg)));
}

/**
 * Lleva las piezas apoyadas a donde quedaron sus muros. Compara los muros de ahora con los de la
 * última vez que se asentó, así que varias operaciones de muro seguidas cuentan como un cambio.
 * Una pieza que ya no puede cumplir su apoyo se suelta y se queda donde estaba.
 */
export function settleAttachments(ctx: Ctx): void {
  const before = ctx.wallsBefore;
  if (before === undefined) return;
  ctx.wallsBefore = undefined;
  const { doc } = ctx;
  for (const id of sortedIds(doc.equipment)) {
    const piece = doc.equipment[id] as Equipment;
    const motion = followMotion(doc, before, piece.attach, piece.position);
    if (motion === "lost") detach(ctx, piece);
    else if (motion && !still(motion)) carryEquipment(ctx, id, motion, new Set());
  }
  for (const id of sortedIds(doc.soffits)) {
    const soffit = doc.soffits[id] as Soffit;
    const motion = followMotion(doc, before, soffit.attach, centroid(soffit.polygon));
    if (motion === "lost") detach(ctx, soffit);
    else if (motion && !still(motion)) carrySoffit(soffit, motion);
  }
}

function followMotion(
  doc: Doc,
  before: ReadonlyMap<string, WallShape>,
  attach: Attach | undefined,
  center: Point,
): Motion | "lost" | undefined {
  if (attach === undefined || attach.to.kind === "equipment") return undefined;
  const pairOf = (id: string): [WallShape, WallShape] | undefined => {
    const old = before.get(id);
    const now = hasId(doc.walls, id) ? doc.walls[id] : undefined;
    return old && now ? [old, sameSense(old, now)] : undefined;
  };
  if (attach.to.kind === "wall") {
    const pair = pairOf(attach.to.wall_id);
    if (pair === undefined || sameShape(...pair)) return undefined;
    const motion = wallMotion(...pair, center);
    const now = pair[1];
    const along = dot(sub(movePoint(center, motion), now.a), unit(sub(now.b, now.a)));
    return along < -EPS || along > wallLength(now) + EPS ? "lost" : motion;
  }
  const a = pairOf(attach.to.wall_a);
  const b = pairOf(attach.to.wall_b);
  if (a === undefined || b === undefined) return undefined;
  if (sameShape(...a) && sameShape(...b)) return undefined;
  return cornerMotion(a, b, center);
}

const sameShape = (p: WallShape, q: WallShape): boolean =>
  dist(p.a, q.a) < 1e-9 && dist(p.b, q.b) < 1e-9 && Math.abs(p.thickness - q.thickness) < 1e-9;

/** El muro de ahora con `a` y `b` en el mismo orden que antes, por si se dibujó al revés. */
const sameSense = (old: WallShape, now: WallShape): WallShape =>
  dot(sub(old.b, old.a), sub(now.b, now.a)) < 0 ? { ...now, a: now.b, b: now.a } : now;

const turnBetween = (old: WallShape, now: WallShape): number => {
  const p = unit(sub(old.b, old.a));
  const q = unit(sub(now.b, now.a));
  const deg = (Math.atan2(cross(p, q), dot(p, q)) * 180) / Math.PI;
  return Math.abs(deg) < 1e-7 ? 0 : deg;
};

/** Cuánto se corrió la cara hacia afuera del muro, para un muro que no giró. */
const faceShift = (old: WallShape, now: WallShape, normal: Point): number =>
  dot(sub(now.a, old.a), normal) + (now.thickness - old.thickness) / 2;

/**
 * Sin giro, la pieza se corre lo mismo que la cara. A lo largo solo acompaña al muro si se movió
 * entero; si el muro se alargó o se acortó, la pieza se queda en su lugar. Con giro, gira en torno
 * al extremo que menos se movió.
 */
function wallMotion(old: WallShape, now: WallShape, center: Point): Motion {
  const { dir, normal } = faceToward(old, center);
  const deg = turnBetween(old, now);
  const da = sub(now.a, old.a);
  const db = sub(now.b, old.b);
  if (deg === 0) {
    const along = dist(da, db) < EPS ? dot(da, dir) : 0;
    const shift = add(scale(normal, faceShift(old, now, normal)), scale(dir, along));
    return { from: center, to: add(center, shift), deg: 0 };
  }
  const pivot = dist(da, { x: 0, y: 0 }) <= dist(db, { x: 0, y: 0 }) ? "a" : "b";
  const thicker = scale(rotateVec(normal, deg), (now.thickness - old.thickness) / 2);
  return { from: old[pivot], to: add(now[pivot], thicker), deg };
}

/** Las dos caras se corrieron: la pieza sigue a la esquina. Si la esquina se abrió o cambió, se suelta. */
function cornerMotion(
  a: readonly [WallShape, WallShape],
  b: readonly [WallShape, WallShape],
  center: Point,
): Motion | "lost" {
  const deg = turnBetween(...a);
  if (Math.abs(deg - turnBetween(...b)) > 1e-6) return "lost";
  const oldA = faceToward(a[0], center);
  const oldB = faceToward(b[0], center);
  const from = faceCorner(oldA, oldB);
  if (from === undefined) return "lost";
  const turned = (face: Face, now: WallShape): Face => {
    const normal = rotateVec(face.normal, deg);
    return {
      point: add(now.a, scale(normal, now.thickness / 2)),
      dir: rotateVec(face.dir, deg),
      normal,
    };
  };
  const newA = turned(oldA, a[1]);
  const newB = turned(oldB, b[1]);
  const to = faceCorner(newA, newB);
  if (to === undefined || !reaches(a[1], to) || !reaches(b[1], to)) return "lost";
  if (deg !== 0) return { from, to, deg };
  // Resolver el corrimiento por cara evita restar dos esquinas calculadas.
  const shift = solveFaces(
    oldA.normal,
    oldB.normal,
    faceShift(...a, oldA.normal),
    faceShift(...b, oldB.normal),
  );
  return shift === undefined ? "lost" : { from, to: add(from, shift), deg };
}

/** ¿El muro llega hasta ese punto? Se deja la holgura de los espesores que se cruzan en la esquina. */
function reaches(wall: WallShape, p: Point): boolean {
  const along = dot(sub(p, wall.a), unit(sub(wall.b, wall.a)));
  const slack = wall.thickness + 50;
  return along >= -slack && along <= wallLength(wall) + slack;
}

/** Vector `v` con `v·m = p` y `v·n = q`. `undefined`: las normales son paralelas. */
export function solveFaces(m: Point, n: Point, p: number, q: number): Point | undefined {
  const det = cross(m, n);
  if (Math.abs(det) < 1e-6) return undefined;
  return { x: (p * n.y - q * m.y) / det, y: (q * m.x - p * n.x) / det };
}

/** Punto donde se cruzan dos caras. */
export function faceCorner(a: Face, b: Face): Point | undefined {
  const base = a.point;
  const offset = solveFaces(a.normal, b.normal, 0, dot(sub(b.point, base), b.normal));
  return offset && add(base, offset);
}

function detach(ctx: Ctx, piece: { id: string; attach?: Attach | undefined }): void {
  delete piece.attach;
  ctx.detached.add(piece.id);
}

/** Mueve un equipo y, detrás de él, lo que está apoyado en él. */
function carryEquipment(ctx: Ctx, id: string, motion: Motion, seen: Set<string>): void {
  if (seen.has(id)) return;
  seen.add(id);
  const piece = ctx.doc.equipment[id] as Equipment;
  piece.position = movePoint(piece.position, motion);
  if (motion.deg !== 0) piece.rotation = addRotation(piece.rotation, motion.deg);
  carryDependents(ctx, id, motion, seen);
}

function carryDependents(ctx: Ctx, hostId: string, motion: Motion, seen: Set<string>): void {
  const follows = (attach: Attach | undefined): boolean =>
    attach?.to.kind === "equipment" && attach.to.equipment_id === hostId;
  for (const id of sortedIds(ctx.doc.equipment)) {
    if (follows(ctx.doc.equipment[id]?.attach)) carryEquipment(ctx, id, motion, seen);
  }
  for (const id of sortedIds(ctx.doc.soffits)) {
    const soffit = ctx.doc.soffits[id] as Soffit;
    if (!follows(soffit.attach) || seen.has(id)) continue;
    seen.add(id);
    carrySoffit(soffit, motion);
  }
}

function carrySoffit(soffit: Soffit, motion: Motion): void {
  soffit.polygon = soffit.polygon.map((p) => movePoint(p, motion));
}

/** Mueve un equipo porque se pidió (no porque se movió su apoyo) y arrastra lo que va con él. */
export function placeEquipment(
  ctx: Ctx,
  piece: Equipment,
  position: Point,
  rotation: number = piece.rotation,
): void {
  const from = { ...piece.position };
  const deg = rotation - piece.rotation;
  const before = equipmentPolygon(piece);
  piece.position = { x: position.x, y: position.y };
  piece.rotation = rotation;
  updateAttach(ctx, piece, from, before, equipmentPolygon(piece), deg);
  const motion = { from, to: piece.position, deg };
  if (!still(motion)) carryDependents(ctx, piece.id, motion, new Set([piece.id]));
}

/**
 * La pieza se movió por su cuenta. Sigue ligada a su muro, con la distancia nueva: si después se
 * mueve el muro, la acompaña, y si la pieza vuelve, todo queda igual. Solo se suelta si quedó
 * metida en el muro. En una esquina, `gap` no alcanza para describir el corrimiento y no cambia.
 */
export function updateAttach(
  ctx: Ctx,
  piece: { id: string; attach?: Attach | undefined },
  center: Point,
  before: readonly Point[],
  after: readonly Point[],
  deg: number,
): void {
  const { attach } = piece;
  if (attach === undefined || attach.to.kind === "equipment") return;
  const next: Attach = { ...attach };
  if (deg !== 0) {
    const angle = normalDeg((attach.angle ?? 0) + deg);
    if (angle === 0) delete next.angle;
    else next.angle = angle;
  }
  if (attach.to.kind === "wall" && hasId(ctx.doc.walls, attach.to.wall_id)) {
    const face = faceToward(ctx.doc.walls[attach.to.wall_id] as Wall, center);
    const change = clearance(face, after) - clearance(face, before);
    if (Math.abs(change) > EPS) next.gap = clean(attach.gap + change);
    if (next.gap < 0 || next.gap > LIMITS.attachGapMm.max) {
      detach(ctx, piece);
      return;
    }
  }
  piece.attach = next;
}

/** Suelta lo que estaba apoyado en un muro o equipo que se borra. */
export function releaseAttached(doc: Doc, hostId: string): void {
  for (const piece of [...Object.values(doc.equipment), ...Object.values(doc.soffits)]) {
    if (piece.attach && attachHosts(piece.attach).includes(hostId)) delete piece.attach;
  }
}

export function attachHosts(attach: Attach): string[] {
  switch (attach.to.kind) {
    case "wall":
      return [attach.to.wall_id];
    case "corner":
      return [attach.to.wall_a, attach.to.wall_b];
    case "equipment":
      return [attach.to.equipment_id];
  }
}
