import type { Attach, Opening, Wall } from "@arquiagent/ops-schema";

import { clearance, type Face, faceToward } from "../attach.ts";
import { roomAt } from "../ceiling.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  clean,
  cleanPt,
  dist,
  dot,
  EPS,
  leftNormal,
  normalDeg,
  type Point,
  pointInPolygon,
  scale,
  sub,
  unit,
  wallLength,
} from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { human, nameOf } from "../names.ts";
import { axesOf, type Body, bodyOf, own, placeOps, reach, relativeOutline } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { moveWallOps } from "./move-wall.ts";
import { apart, heightOf, othersOf, rangeOf } from "./neighbours.ts";
import { freeSpan, openingMove, openingRange, wallOf } from "./openings.ts";
import { dragService, servicesOf } from "./services.ts";
import { type Side, sideOfWall, sidesOf, wallNear } from "./sides.ts";
import { attachOf, flatTurn, newAttach } from "./snap.ts";
import { stop } from "./stop.ts";
import { wallWords } from "./view.ts";

type MoveTo = CommandOf<"move_to">;

/** A menos de esto de un muro, la pieza se apoya en él, mm. */
const WALL_PULL = 200;
/** A menos de esto del canto de un vecino, de una esquina o de un centro, calza con él, mm. */
const EDGE_PULL = 80;
/** Lo que se suelta a mano no trae milímetros que alguien haya querido. */
const STEP = 10;
const round = (mm: number): number => Math.round(mm / STEP) * STEP;

/**
 * Deja una pieza donde la soltó la mano. Corre en cada cuadro del arrastre y otra vez en el servidor:
 * con lo mismo da siempre lo mismo.
 */
export function moveTo(context: Ask, command: MoveTo): Draft {
  const { doc } = context;
  const { id, at } = command;
  const wall = own(doc.walls, id);
  if (wall) return dragWall(context, command, wall);
  const opening = own(doc.openings, id);
  if (opening) return dragOpening(context, command, opening);
  const service = own(servicesOf(doc), id);
  if (service) return dragService(context, command, service);
  const body = bodyOf(doc, id);
  if (body === undefined) stop(`No se puede mover ${nameOf(doc, id)}.`);
  const turned = command.rotation === undefined ? 0 : normalDeg(command.rotation - body.rotation);
  const held = body.kind === "equipment" ? turned : 0;
  const name = nameOf(doc, id);
  if (command.magnet === false) return letGo(doc, body, cleanPt(at), held, name);
  const leaned = lean(context, body, at, held);
  if (leaned) return leaned;
  const near = beside(doc, body, at, held);
  return letGo(doc, body, near, held, name);
}

/** Queda donde se soltó. Si ya no está junto a lo que la sostenía, deja de estar apoyada. */
function letGo(doc: Doc, body: Body, center: Point, deg: number, name: string): Draft {
  const attach = keptAttach(doc, body, center, deg);
  const ops = placeOps(doc, body, center, deg, attach && newAttach(body, attach));
  if (ops.length > 0 && body.attach !== undefined && attach === undefined) {
    if (body.kind === "equipment") {
      ops.push({ op: "equipment.set", id: body.id, patch: { attach: null } });
    } else if (body.kind === "soffit") {
      ops.push({ op: "soffit.set", id: body.id, patch: { attach: null } });
    }
  }
  const moved = dist(center, body.center);
  return {
    ops,
    said:
      moved < 1 ? `Giré ${name}.` : `Moví ${name} ${human(moved < 100 ? moved : round(moved))}.`,
  };
}

/** En qué sigue apoyada: corrió a lo largo de su muro, o sigue sobre el equipo del que cuelga. */
function keptAttach(doc: Doc, body: Body, center: Point, deg: number): Attach | undefined {
  const { attach } = body;
  if (attach === undefined) return undefined;
  const { to } = attach;
  if (to.kind === "equipment") {
    const host = bodyOf(doc, to.equipment_id);
    return host && pointInPolygon(center, host.outline) ? attach : undefined;
  }
  if (Math.abs(deg) > EPS) return undefined;
  const after = relativeOutline(body).map((p) => add(center, p));
  const beside = (id: string): boolean => {
    const wall = own(doc.walls, id);
    if (wall === undefined) return false;
    const face = faceToward(wall, body.center);
    const along = dot(sub(center, wall.a), face.dir);
    const same = Math.abs(clearance(face, after) - clearance(face, body.outline)) < EPS;
    return same && along > 0 && along < wallLength(wall);
  };
  if (to.kind === "wall") return beside(to.wall_id) ? attach : undefined;
  const kept = [to.wall_a, to.wall_b].filter(beside);
  if (kept.length === 2) return attach;
  const [wall_id] = kept;
  return wall_id === undefined ? undefined : { ...attach, to: { kind: "wall", wall_id } };
}

// ---------- Muros cercanos ----------

/** Caras de muro del recinto en que se soltó; soltada fuera, las del recinto de donde viene. */
function facesAround(doc: Doc, at: Point, from: Point): Side[] {
  const rooms = interiorRooms(doc);
  const room = roomAt(rooms, at) ?? roomAt(rooms, from);
  if (room) return sidesOf(room);
  if (rooms.length > 0) return rooms.flatMap(sidesOf);
  return sortedIds(doc.walls).flatMap((id) => sideOfWall(doc, id, at) ?? []);
}

/** Giro que la deja de espaldas al muro. Puesta en ángulo a mano, se queda en su ángulo. */
function turnFor(doc: Doc, body: Body, face: Face, held: number): number {
  const flat = normalDeg(flatTurn(doc, body, face.normal, 0) - held);
  const quarters = flat / 90;
  return Math.abs(quarters - Math.round(quarters)) < 1e-3 ? normalDeg(held + flat) : held;
}

function lean(context: Ask, body: Body, at: Point, held: number): Draft | null {
  const { doc, frame } = context;
  const near = facesAround(doc, at, body.center)
    .flatMap((side) => {
      const { normal, dir, point } = side.face;
      const deg = turnFor(doc, body, side.face, held);
      const outline = relativeOutline(body, deg);
      const depth = reach(outline, normal);
      const gap = dot(sub(at, point), normal) - depth;
      const [low, high] = [reach(outline, dir), reach(outline, scale(dir, -1))];
      const along = dot(sub(at, side.a), dir);
      if (gap > WALL_PULL || low + high > side.length + EPS) return [];
      if (along < -high - WALL_PULL || along > side.length + low + WALL_PULL) return [];
      // Entre dos muros parecidos, el que no la hace girar.
      const effort = Math.abs(gap) + (Math.abs(normalDeg(deg - held)) < EPS ? 0 : WALL_PULL / 2);
      return [{ side, deg, outline, depth, low, high, along, effort }];
    })
    .sort((x, y) => x.effort - y.effort)[0];
  if (near === undefined) return null;
  const { side, deg, outline, depth, low, high } = near;
  const { normal, dir } = side.face;
  const last = side.length - high;
  const place = (along: number): Point => add(add(side.a, scale(dir, along)), scale(normal, depth));
  const wanted = Math.min(last, Math.max(low, near.along));
  const pulls = [low - wanted, last - wanted, ...edges(doc, body, outline, place(wanted), dir)];
  const along = Math.min(last, Math.max(low, pulled(wanted, pulls)));
  const center = cleanPt(place(along));
  const attach = newAttach(
    body,
    attachOf({ kind: "wall", wall_id: wallNear(doc, side, center) }, 0, tilt(doc, body, side, deg)),
  );
  return {
    ops: placeOps(doc, body, center, deg, attach),
    said: `Moví ${nameOf(doc, body.id)}: quedó contra ${wallWords(frame, normal)}.`,
  };
}

/** Ángulo con que quedó respecto de tener la espalda plana contra el muro. */
const tilt = (doc: Doc, body: Body, side: Side, deg: number): number =>
  body.kind === "equipment" ? normalDeg(deg - flatTurn(doc, body, side.face.normal, 0)) : 0;

// ---------- Vecinos ----------

/** El tirón más corto que alcance a llegar; sin ninguno, al centímetro. */
function pulled(wanted: number, pulls: readonly number[]): number {
  const [least] = pulls
    .filter((pull) => Math.abs(pull) <= EDGE_PULL)
    .sort((x, y) => Math.abs(x) - Math.abs(y));
  return least === undefined ? round(wanted) : wanted + least;
}

/** Cuánto correrla por `dir` para calzar con lo que tiene al lado: canto con canto. */
function edges(
  doc: Doc,
  body: Body,
  outline: readonly Point[],
  center: Point,
  dir: Point,
): number[] {
  const across = leftNormal(dir);
  const here = outline.map((p) => add(center, p));
  const [mine, band] = [rangeOf(here, dir), rangeOf(here, across)];
  const over = heightOf(doc, body.id);
  return othersOf(doc, body.id).flatMap((other) => {
    const [theirs, row] = [rangeOf(other.outline, dir), rangeOf(other.outline, across)];
    const level = apart(over, heightOf(doc, other.id)) < -EPS;
    const between = apart(band, row);
    if (!level) {
      // Una campana sobre la cocina: centro con centro.
      const middle = (theirs.low + theirs.high - mine.low - mine.high) / 2;
      return between < -EPS ? [middle] : [];
    }
    if (between < -EPS) return [theirs.low - mine.high, theirs.high - mine.low];
    // Espalda con espalda, como en una isla: las puntas en la misma línea.
    return between <= EDGE_PULL ? [theirs.low - mine.low, theirs.high - mine.high] : [];
  });
}

/** Lejos de los muros: calza con sus vecinos en los dos sentidos. */
function beside(doc: Doc, body: Body, at: Point, deg: number): Point {
  const outline = relativeOutline(body, deg);
  const [x, y] = axesOf(body.rotation + deg);
  const pullX = edges(doc, body, outline, at, x);
  const pullY = edges(doc, body, outline, at, y);
  const least = (pulls: number[]): number | undefined =>
    pulls.filter((p) => Math.abs(p) <= EDGE_PULL).sort((p, q) => Math.abs(p) - Math.abs(q))[0];
  const [dx, dy] = [least(pullX), least(pullY)];
  if (dx === undefined && dy === undefined) return { x: round(at.x), y: round(at.y) };
  return cleanPt(add(at, add(scale(x, dx ?? 0), scale(y, dy ?? 0))));
}

// ---------- Muros y vanos ----------

function dragWall({ doc }: Ask, command: MoveTo, wall: Wall): Draft {
  const dir = unit(sub(wall.b, wall.a));
  const normal = leftNormal(dir);
  const middle = scale(add(wall.a, wall.b), 0.5);
  const wanted = dot(sub(command.at, middle), normal);
  let shift = clean(wanted);
  if (command.magnet !== false) {
    // En la misma línea que otro muro paralelo.
    const lines = Object.values(doc.walls)
      .filter((other) => other.id !== wall.id)
      .filter((other) => Math.abs(dot(unit(sub(other.b, other.a)), normal)) < 1e-6)
      .map((other) => dot(sub(other.a, middle), normal) - wanted)
      .filter((pull) => Math.abs(wanted + pull) > EPS);
    shift = clean(pulled(wanted, lines));
  }
  const name = "el muro";
  if (Math.abs(shift) < 1) return { ops: [], said: `No moví ${name}.` };
  const { ops, companions } = moveWallOps(doc, wall.id, scale(normal, shift));
  const also = companions.length > 0 ? ", junto con el que sigue en la misma línea" : "";
  return { ops, said: `Corrí ${name} ${human(Math.abs(shift))}${also}.` };
}

function dragOpening({ doc }: Ask, command: MoveTo, opening: Opening): Draft {
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  const [low, high] = openingRange(doc, opening);
  const clamp = (offset: number): number => Math.min(high, Math.max(low, offset));
  const wanted = clamp(dot(sub(command.at, wall.a), dir) - opening.width / 2);
  let offset = wanted;
  if (command.magnet !== false) {
    const [from, to] = freeSpan(doc, wall, wanted + opening.width / 2);
    const pulls = [low, high, (from + to - opening.width) / 2].map((place) => place - wanted);
    // Al centímetro desde la esquina, que es desde donde se mide.
    offset = clamp(from + pulled(wanted - from, pulls));
  }
  const moved = Math.abs(offset - opening.offset);
  const name = nameOf(doc, opening.id);
  return {
    ops: moved < EPS ? [] : [openingMove(opening, offset)],
    said: `Corrí ${name} ${human(moved)} por su muro.`,
  };
}
