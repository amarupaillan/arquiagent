import type { Op, Pt, Wall } from "@arquiagent/ops-schema";
import type { CommandOption } from "@arquiagent/plan-contract";

import { apply } from "../apply.ts";
import { roomAt } from "../ceiling.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  centroid,
  cleanPt,
  cross,
  dist,
  dot,
  EPS,
  type Point,
  pointInPolygon,
  pointSegmentDistance,
  scale,
  sub,
  unit,
} from "../geometry.ts";
import { interiorRooms, type InteriorRoom, type RoomSide } from "../interior.ts";
import { human, nameOf } from "../names.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { innerPoint } from "./move-wall.ts";
import { ask, option, stop } from "./stop.ts";
import { tryOps } from "./trial.ts";
import { directionWords, type Frame, nearestDirection, wallWords } from "./view.ts";

type AddWall = CommandOf<"add_wall">;

/** Tabique liviano corriente. Se dice en la respuesta, para que se pueda corregir. */
export const NEW_WALL_THICKNESS_MM = 100;
/** Hasta dónde se busca un lugar parecido, y cada cuánto. */
const NEARBY_MM = 2000;
const NEARBY_STEP_MM = 50;

/** Por dónde va el muro: un punto de su eje, su dirección y el recinto que cruza. */
interface Line {
  room: InteriorRoom;
  through: Point;
  dir: Point;
}
/** Donde el eje se topa con un muro del recinto: su cara y su propio eje. */
interface Stop {
  wall: Wall;
  face: Point;
  axis: Point;
}

/**
 * Un muro nuevo dentro de un recinto cerrado. Las puntas quedan en el eje de los muros que toca, para
 * que el recinto quede de verdad dividido; si lo divide, la otra mitad hereda nombre, piso y cielo.
 */
export function addWall(context: Ask, command: AddWall): Draft {
  const { doc } = context;
  const thickness = command.thickness ?? NEW_WALL_THICKNESS_MM;
  const line = lineOf(context, command, thickness);
  const wall = wallOn(context, command, line, thickness);
  const trouble = troubleOf(doc, wall, line, thickness);
  if (trouble) return elsewhere(context, command, line, thickness, trouble);

  const { ops, spaces } = withSpaces(doc, wall.op, line.room);
  const size = `de ${human(wall.length)} de largo y ${human(thickness)} de espesor`;
  const now = spaces.length > 1 ? ` Ahora hay dos recintos: ${spaces.join(" y ")}.` : "";
  return { ops, said: `Agregué un muro nuevo ${size}.${now}` };
}

// ---------- Por dónde pasa ----------

function lineOf(context: Ask, command: AddWall, thickness: number): Line {
  const { doc } = context;
  const { at } = command;
  const rooms = interiorRooms(doc);
  if (rooms.length === 0) {
    stop(
      "No encuentro un recinto cerrado donde poner el muro. Cierre primero los muros de afuera.",
    );
  }
  if (at.kind === "beside") return beside(context, command, at, rooms, thickness);
  if (at.kind === "middle") {
    const room = roomNamed(doc, rooms, command, at.space_id);
    const dir = direction(context, command, room);
    const across = { x: -dir.y, y: dir.x };
    const along = room.polygon.map((p) => dot(p, across));
    const half = (Math.min(...along) + Math.max(...along)) / 2;
    const inside = centroid(room.polygon);
    return { room, dir, through: add(inside, scale(across, half - dot(inside, across))) };
  }
  // La cara de un muro es el borde del recinto: el muro nuevo sale derecho de ella.
  const touched = rooms
    .flatMap((room) => room.sides.map((side) => ({ room, side })))
    .find(({ side }) => pointSegmentDistance(at.at, side.a, side.b) <= 1);
  if (touched) {
    const { room, side } = touched;
    const dir = command.run ? direction(context, command, room) : side.inward;
    // A lo largo de la misma cara no es un muro nuevo.
    if (Math.abs(dot(dir, side.inward)) > 0.2)
      return { room, dir, through: add(at.at, side.inward) };
    stop("Ahí ya hay un muro. Toque el piso por donde quiere que pase el nuevo.");
  }
  const room = roomAt(rooms, at.at);
  if (room === undefined) stop("Ese punto queda fuera de los muros. Toque el piso de un recinto.");
  return { room, dir: direction(context, command, room), through: at.at };
}

function beside(
  { doc, frame }: Ask,
  command: AddWall,
  at: Extract<AddWall["at"], { kind: "beside" }>,
  rooms: readonly InteriorRoom[],
  thickness: number,
): Line {
  if (!own(doc.walls, at.wall_id)) stop("Ese muro ya no está en el plano.");
  const seen = rooms.flatMap((room) =>
    room.sides.filter((side) => side.wall_ids.includes(at.wall_id)).map((side) => ({ room, side })),
  );
  const named = at.space_id && own(doc.spaces, at.space_id);
  const mine = named ? seen.filter(({ room }) => holds(room, named.anchor)) : seen;
  const [first] = mine;
  if (!first) stop("Ese muro no da a ningún recinto cerrado: no sé hacia qué lado medir.");
  const beyond = (side: RoomSide): CommandOption => {
    const middle = add(scale(add(side.a, side.b), 0.5), scale(side.inward, at.gap));
    const words = directionWords(frame, nearestDirection(frame, side.inward));
    const run = nearestRun(frame, unit(sub(side.b, side.a)));
    const point = cleanPt(add(middle, scale(side.inward, thickness / 2)));
    return option(`El lado ${words}`, { ...command, at: { kind: "point", at: point }, run });
  };
  if (new Set(mine.map(({ room }) => room.id)).size > 1) {
    const options = mine.flatMap(({ room, side }): CommandOption[] => {
      const id = spaceIn(doc, room);
      const label = id === undefined ? undefined : doc.spaces[id]?.name;
      if (id !== undefined && label !== undefined) {
        return [option(label, { ...command, at: { ...at, space_id: id } })];
      }
      return [beyond(side)];
    });
    ask("Ese muro da a dos recintos. ¿En cuál va el nuevo?", options);
  }
  // Un muro que termina dentro del recinto tiene dos caras en él.
  const faces = mine.filter(
    ({ side }, i) => !mine.slice(0, i).some((o) => dot(o.side.inward, side.inward) > 0.99),
  );
  if (faces.length > 1)
    ask(
      "¿A qué lado de ese muro va el nuevo?",
      faces.map(({ side }) => beyond(side)),
    );
  const { room, side } = first;
  const dir = unit(sub(side.b, side.a));
  const middle = scale(add(side.a, side.b), 0.5);
  const free = freeFrom(room, middle, side);
  if (at.gap + thickness > free + EPS) {
    stop(`Ahí el muro quedaría fuera: hay ${human(free)} libres desde ese muro.`);
  }
  return { room, dir, through: add(middle, scale(side.inward, at.gap + thickness / 2)) };
}

/** Lo que hay desde una cara hasta el muro de enfrente. */
function freeFrom(room: InteriorRoom, from: Point, side: RoomSide): number {
  const hits = room.sides.flatMap((other) => {
    const t = side === other ? undefined : meets(from, side.inward, other.a, other.b);
    return t === undefined || t <= EPS ? [] : [t];
  });
  return hits.length > 0 ? Math.min(...hits) : 0;
}

const holds = (room: InteriorRoom, p: Point): boolean => pointInPolygon(p, room.polygon);
const spaceIn = (doc: Doc, room: InteriorRoom): string | undefined =>
  sortedIds(doc.spaces).find((id) => holds(room, doc.spaces[id]?.anchor as Point));

function roomNamed(
  doc: Doc,
  rooms: readonly InteriorRoom[],
  command: AddWall,
  spaceId: string | undefined,
): InteriorRoom {
  if (spaceId !== undefined) {
    const space = own(doc.spaces, spaceId) ?? stop("Ese recinto ya no está en el plano.");
    return (
      rooms.find((room) => holds(room, space.anchor)) ??
      stop(`Los muros de ${space.name} no están cerrados: no sé hasta dónde llega el muro.`)
    );
  }
  const [only, another] = rooms;
  if (only && !another) return only;
  const named = rooms.flatMap((room) => {
    const id = spaceIn(doc, room);
    return id === undefined ? [] : [id];
  });
  if (named.length < 2) {
    stop("Hay varios recintos y no sé en cuál va el muro. Toque el piso por donde pasa.");
  }
  return ask(
    "¿En qué recinto va el muro?",
    named.map((id) =>
      option(doc.spaces[id]?.name ?? "", { ...command, at: { kind: "middle", space_id: id } }),
    ),
  );
}

/** Dirección del recinto que más se parece a la que se pidió, vista desde la pantalla. */
function direction({ frame }: Ask, command: AddWall, room: InteriorRoom): Point {
  if (command.run === undefined) {
    const label = frame.scene
      ? { across: "De lado a lado", away: "Hacia el fondo" }
      : { across: "Horizontal", away: "Vertical" };
    ask(
      "¿En qué sentido va el muro?",
      (["across", "away"] as const).map((run) => option(label[run], { ...command, run })),
    );
  }
  const wanted = command.run === "across" ? frame.right : frame.up;
  const dirs = room.sides.map((side) => unit(sub(side.b, side.a)));
  const [best] = dirs.sort((p, q) => Math.abs(dot(q, wanted)) - Math.abs(dot(p, wanted)));
  const dir = best ?? wanted;
  return dot(dir, wanted) < 0 ? scale(dir, -1) : dir;
}

const nearestRun = (frame: Frame, dir: Point): "across" | "away" =>
  Math.abs(dot(dir, frame.right)) >= Math.abs(dot(dir, frame.up)) ? "across" : "away";

// ---------- De dónde a dónde ----------

interface Planned {
  op: Extract<Op, { op: "wall.add" }>;
  /** Largo que se ve, entre las caras. */
  length: number;
  /** Muros a los que llega. */
  stops: Stop[];
}

function wallOn({ doc, frame }: Ask, command: AddWall, line: Line, thickness: number): Planned {
  const { room, through, dir } = line;
  const start = stopAt(doc, room, through, scale(dir, -1));
  const end = stopAt(doc, room, through, dir);
  if (!start || !end) stop("Ahí el muro no llega a ningún otro. Toque el piso dentro del recinto.");
  const free = dist(start.face, end.face);
  // Siempre en el mismo orden: el muro es el mismo se mire desde donde se mire.
  const op = (p: Point, q: Point): Planned["op"] => {
    const [a, b] = [cleanPt(p), cleanPt(q)].sort((m, n) => m.x - n.x || m.y - n.y) as [Pt, Pt];
    return { op: "wall.add", a, b, thickness, kind: "new" };
  };
  const { length } = command;
  if (length !== undefined && length > free + 1) {
    stop(`Un muro de ${human(length)} no cabe ahí: hay ${human(free)} libres.`);
  }
  if (length === undefined || length > free - 1) {
    return { op: op(start.axis, end.axis), length: free, stops: [start, end] };
  }
  const ends = [
    { from: start, to: dir },
    { from: end, to: scale(dir, -1) },
  ].map((item) => ({ ...item, side: nearestDirection(frame, scale(item.to, -1)) }));
  const [one, two] = ends as [(typeof ends)[0], (typeof ends)[0]];
  // Un punto en la cara de un muro ya dice de cuál sale.
  const near = ends.find(({ from }) => dist(from.face, through) <= 2);
  const wanted = command.from ? ends.find(({ side }) => side === command.from) : near;
  if (!wanted) {
    ask(
      "¿De qué muro sale?",
      [two, one].map(({ side, to }) =>
        option(`Desde ${wallWords(frame, to)}`, { ...command, from: side }),
      ),
    );
  }
  const tip = add(wanted.from.face, scale(wanted.to, length));
  return { op: op(tip, wanted.from.axis), length, stops: [wanted.from] };
}

/** El primer muro del recinto que se encuentra al avanzar. */
function stopAt(doc: Doc, room: InteriorRoom, from: Point, dir: Point): Stop | undefined {
  const [first] = room.sides
    .flatMap((side) => {
      const t = meets(from, dir, side.a, side.b);
      return t === undefined || t < -1e-3 ? [] : [{ side, t }];
    })
    .sort((p, q) => p.t - q.t);
  if (!first) return undefined;
  const face = add(from, scale(dir, first.t));
  const walls = first.side.wall_ids.map((id) => doc.walls[id] as Wall);
  const [wall] = walls.sort(
    (p, q) => pointSegmentDistance(face, p.a, p.b) - pointSegmentDistance(face, q.a, q.b),
  );
  if (!wall) return undefined;
  const along = sub(wall.b, wall.a);
  const t = cross(sub(wall.a, face), along) / cross(dir, along);
  return { wall, face, axis: add(face, scale(dir, t)) };
}

/** A qué distancia se cruza una línea con un tramo. */
function meets(from: Point, dir: Point, a: Point, b: Point): number | undefined {
  const along = sub(b, a);
  const turn = cross(dir, along);
  if (Math.abs(turn) < 1e-9) return undefined;
  const at = cross(sub(a, from), dir) / turn;
  // Una esquina la comparten dos lados: con cualquiera basta.
  if (at < -1e-6 || at > 1 + 1e-6) return undefined;
  return cross(sub(a, from), along) / turn;
}

// ---------- Que no estorbe ----------

/** Por qué no puede ir ahí. undefined: puede. */
function troubleOf(doc: Doc, wall: Planned, line: Line, thickness: number): string | undefined {
  for (const { wall: host, axis } of wall.stops) {
    const dir = unit(sub(host.b, host.a));
    const at = dot(sub(axis, host.a), dir);
    const half = thickness / 2 / Math.max(0.2, Math.abs(cross(line.dir, dir)));
    const hit = sortedIds(doc.openings).find((id) => {
      const opening = doc.openings[id];
      if (!opening || opening.wall_id !== host.id) return false;
      return at + half > opening.offset + EPS && at - half < opening.offset + opening.width - EPS;
    });
    if (hit) return `El muro llegaría justo a ${nameOf(doc, hit)}.`;
  }
  const beside = sortedIds(doc.walls).some((id) => {
    const other = doc.walls[id] as Wall;
    const dir = unit(sub(other.b, other.a));
    if (other.kind === "demolish" || Math.abs(cross(dir, line.dir)) > 0.05) return false;
    const middle = scale(add(wall.op.a, wall.op.b), 0.5);
    return pointSegmentDistance(middle, other.a, other.b) < (thickness + other.thickness) / 2 - EPS;
  });
  if (beside) return "Ahí ya hay un muro.";
  const trial = tryOps(doc, [wall.op]);
  return trial.ok ? undefined : trial.message;
}

/** No cabe donde se pidió: se ofrece el lugar libre más cercano a cada lado, sin elegirlo solo. */
function elsewhere(
  context: Ask,
  command: AddWall,
  line: Line,
  thickness: number,
  trouble: string,
): never {
  const { doc, frame } = context;
  const side = { x: -line.dir.y, y: line.dir.x };
  const run = nearestRun(frame, line.dir);
  const options = [side, scale(side, -1)].flatMap((toward): CommandOption[] => {
    for (let mm = NEARBY_STEP_MM; mm <= NEARBY_MM; mm += NEARBY_STEP_MM) {
      const through = cleanPt(add(line.through, scale(toward, mm)));
      if (!holds(line.room, through)) return [];
      const next: AddWall = { ...command, at: { kind: "point", at: through }, run };
      try {
        const moved = lineOf(context, next, thickness);
        if (Math.abs(cross(moved.dir, line.dir)) > 1e-6) return [];
        if (troubleOf(doc, wallOn(context, next, moved, thickness), moved, thickness)) continue;
      } catch {
        // Ahí falta otro dato o no llega a un muro: ese lugar no se ofrece.
        return [];
      }
      const words = directionWords(frame, nearestDirection(frame, toward));
      return [option(`Correrlo ${human(mm)} ${words}`, next)];
    }
    return [];
  });
  if (options.length === 0) stop(trouble);
  return ask(`${trouble} ¿Lo corro?`, options);
}

// ---------- Los recintos que quedan ----------

function withSpaces(
  doc: Doc,
  wall: Op,
  room: InteriorRoom,
): { ops: Op[]; /** Nombres, si quedó dividido. */ spaces: string[] } {
  const id = spaceIn(doc, room);
  const space = id === undefined ? undefined : doc.spaces[id];
  const split = apply(doc, [wall]);
  if (!id || !space || !split.ok) return { ops: [wall], spaces: [] };
  const parts = interiorRooms(split.value)
    .map((part) => ({ part, inside: innerPoint(part.polygon) }))
    .filter(({ inside }) => holds(room, inside))
    .sort((p, q) => q.part.area_m2 - p.part.area_m2);
  const keeps = parts.find(({ part }) => holds(part, space.anchor) && !onEdge(part, space.anchor));
  const [mine] = keeps ? [keeps] : parts;
  if (!mine) return { ops: [wall], spaces: [] };
  const ops: Op[] = [wall];
  if (!keeps) ops.push({ op: "space.set", id, patch: { anchor: cleanPt(mine.inside) } });
  const names = [space.name];
  for (const other of parts) {
    if (other === mine) continue;
    const name = freeName(doc, space.name, names);
    names.push(name);
    const { use, floor_z } = space;
    ops.push({
      op: "space.add",
      name,
      anchor: cleanPt(other.inside),
      ...(use === undefined ? {} : { use }),
      ...(floor_z === undefined ? {} : { floor_z }),
    });
    ops.push(...ceilingsLike(doc, id, ops));
  }
  return { ops, spaces: names };
}

const onEdge = (room: InteriorRoom, p: Point): boolean =>
  room.sides.some((side) => pointSegmentDistance(p, side.a, side.b) < 10);

/** "Cocina 2", o el número que siga. */
function freeName(doc: Doc, name: string, taken: readonly string[]): string {
  const used = new Set([...Object.values(doc.spaces).map((space) => space.name), ...taken]);
  const base = name.replace(/ \d+$/, "");
  let number = 2;
  while (used.has(`${base} ${number}`)) number += 1;
  return `${base} ${number}`;
}

/** El mismo cielo para la mitad nueva: su forma está dada en el plano, así que calza sola. */
function ceilingsLike(doc: Doc, spaceId: string, ops: readonly Op[]): Op[] {
  const after = apply(doc, ops);
  if (!after.ok) return [];
  const [added] = Object.keys(after.value.spaces).filter(
    (id) => !Object.hasOwn(doc.spaces, id) && !coveredBy(after.value, id),
  );
  if (added === undefined) return [];
  return sortedIds(doc.ceilings).flatMap((id): Op[] => {
    const ceiling = doc.ceilings[id];
    if (!ceiling || ceiling.space_id !== spaceId || ceiling.polygon) return [];
    const { shape, thickness, state } = ceiling;
    return [
      {
        op: "ceiling.add",
        space_id: added,
        shape,
        ...(thickness === undefined ? {} : { thickness }),
        ...(state === undefined ? {} : { state }),
      },
    ];
  });
}
const coveredBy = (doc: Doc, spaceId: string): boolean =>
  Object.values(doc.ceilings).some((ceiling) => ceiling.space_id === spaceId);
