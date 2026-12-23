import type { Equipment, Op, Pt, ServiceHost, ServicePoint } from "@arquiagent/ops-schema";
import { LIMITS } from "@arquiagent/ops-schema";

import { type CounterPrefix, type Doc, nextId, sortedIds } from "../doc.ts";
import {
  add as addPt,
  clean,
  cleanPt,
  dist,
  dot,
  equipmentPolygon,
  leftNormal,
  type Point,
  pointInPolygon,
  pointSegmentDistance,
  rotateVec,
  scale,
  sub,
  unit,
  wallLength,
} from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { capital, human, nameOf, of, to as toThe, withArticle } from "../names.ts";
import { servedBy } from "../services/missing.ts";
import { SERVICES, withNeed } from "../services/kinds.ts";
import { servicePlace } from "../services/place.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { stop } from "./stop.ts";
import { alignedVector, directionWords, isVertical } from "./view.ts";

type AddService = CommandOf<"add_service">;

/** Tocado a menos de esto de la cara de un muro, el punto va en el muro, mm. */
const WALL_PULL = 250;
/** Hasta dónde se busca el muro de atrás de un equipo, desde su espalda, mm. */
const BEHIND = 400;
/** Dos puntos seguidos en un mismo muro o bajo un mismo equipo, mm. */
const SLOT = 150;
/** Un desagüe supuesto queda bajo el equipo, a esta distancia de su espalda, mm. */
const DRAIN_IN = 150;
/** Del canto de una puerta a un punto, mm. */
const DOOR_GAP = 100;
const CHANNEL_LENGTH = 1000;
const CHANNEL_WIDTH = 200;

export const servicesOf = (doc: Doc): Record<string, ServicePoint> => doc.services ?? {};

// ---------- Agregar ----------

export function addService(context: Ask, command: AddService): Draft {
  const { doc } = context;
  const { service, at, channel, label } = command;
  const wall = command.wall_id === undefined ? undefined : own(doc.walls, command.wall_id);
  if (command.wall_id !== undefined && wall === undefined) {
    stop("Ese muro ya no está en el plano.");
  }
  const equipment = served(doc, command);
  const { name } = SERVICES[service];
  const thing = channel
    ? "la canaleta"
    : label
      ? withArticle(label)
      : service === "drain"
        ? "el desagüe"
        : `el punto de ${name}`;
  if (
    equipment &&
    at === undefined &&
    wall === undefined &&
    servedBy(doc, equipment.id).has(service)
  ) {
    stop(`${capital(nameOf(doc, equipment.id))} ya tiene ${name}.`);
  }
  if (equipment === undefined && at === undefined && wall === undefined) {
    stop(`Toque el lugar donde va ${thing}, o el equipo que lo necesita.`);
  }
  if (channel && wall) stop("Una canaleta va en el piso: toque el lugar donde va.");
  if (channel && service !== "drain") stop("Una canaleta es solo para el desagüe.");
  const id = nextId(doc, "p" satisfies CounterPrefix, servicesOf(doc));
  const assumed: string[] = [];
  const facts: Op[] = [];
  const guess = (field: string, words: string): void => {
    assumed.push(words);
    facts.push({
      op: "fact.set",
      key: `${id}.${field}`,
      fact: { source: "default", sure: "assumed" },
    });
  };

  const add: Extract<Op, { op: "service.add" }> = {
    op: "service.add",
    service,
    host: { on: "floor", at: { x: 0, y: 0 } },
    ...(equipment ? { equipment_ids: [equipment.id] } : {}),
    ...(label ? { label } : {}),
  };
  let where: string;
  if (channel) {
    const middle = at ?? (equipment as Equipment).position;
    const length = channel.length ?? CHANNEL_LENGTH;
    const width = channel.width ?? CHANNEL_WIDTH;
    if (width < LIMITS.channelWidthMm.min || width > LIMITS.channelWidthMm.max) {
      stop(
        `El ancho de una canaleta va de ${human(LIMITS.channelWidthMm.min)} a ${human(LIMITS.channelWidthMm.max)}.`,
      );
    }
    const half = scale(channelDir(context, channel, equipment, middle), length / 2);
    add.host = { on: "floor", at: cleanPt(sub(middle, half)) };
    add.run = { to: cleanPt(addPt(middle, half)), width };
    where = ` de ${human(length)} de largo y ${human(width)} de ancho`;
    if (channel.length === undefined || channel.width === undefined) guess("run", "su medida");
    if (at === undefined) guess("host", "el lugar");
  } else if (wall) {
    add.host = hostOn(doc, wall, command.along);
    where = ` ${placeWords(add.host)}`;
    if (command.along === undefined) guess("host", "el lugar");
    if (command.z === undefined) where += ", sin altura todavía";
  } else if (at) {
    add.host = hostAt(doc, service, at, equipment);
    where = ` ${placeWords(add.host)}`;
  } else {
    add.host = hostFor(doc, service, equipment as Equipment);
    where = ` ${placeWords(add.host)}`;
    guess("host", "el lugar");
  }
  if (command.z !== undefined) {
    if (add.host.on !== "wall") stop("La altura se puede dar solo a un punto que va en un muro.");
    if (wall) insideHeight(doc, wall, command.z);
    add.host = { ...add.host, z: heightOrStop(command.z) };
    where += `, a ${human(command.z)} del piso`;
  }
  const forWhom = equipment ? ` para ${nameOf(doc, equipment.id)}` : "";
  // Una ventilación en un muro ventila el recinto: no le falta un equipo.
  const loose =
    equipment || (wall && service === "exhaust") ? "" : " Quedó suelto: dígame a qué equipo sirve.";
  const guessed =
    assumed.length === 0
      ? ""
      : ` ${capital(assumed.join(" y "))} ${assumed.length === 1 ? "es un supuesto" : "son supuestos"}: corríjalo si no es así.`;
  return { ops: [add, ...facts], said: `Puse ${thing}${forWhom}${where}.${guessed}${loose}` };
}

/** El equipo que nombró o, si tocó uno, ese. */
function served(doc: Doc, { equipment_id, at }: AddService): Equipment | undefined {
  if (equipment_id !== undefined) {
    return own(doc.equipment, equipment_id) ?? stop("Ese equipo ya no está en el plano.");
  }
  if (at === undefined) return undefined;
  const id = sortedIds(doc.equipment).find((item) =>
    pointInPolygon(at, equipmentPolygon(doc.equipment[item] as Equipment)),
  );
  return id === undefined ? undefined : doc.equipment[id];
}

/** Un punto no va más arriba que su muro. */
export function insideHeight(doc: Doc, wall: Doc["walls"][string], z: number): void {
  const top = wall.height ?? doc.level.ceiling_h;
  if (top !== undefined && z > top) stop(`El muro mide ${human(top)} de alto: ahí ya no hay muro.`);
}

function heightOrStop(z: number): number {
  if (z > LIMITS.serviceHeightMm.max) stop(`${human(z)} es demasiado alto para un punto.`);
  return z;
}

const placeWords = (host: ServiceHost): string =>
  host.on === "wall" ? "en el muro" : host.on === "ceiling" ? "en el cielo" : "en el piso";

/** Donde tocó: en el muro, si está al lado; la extracción sale por el cielo; lo demás, en el piso. */
function hostAt(
  doc: Doc,
  service: ServicePoint["service"],
  at: Point,
  equipment: Equipment | undefined,
): ServiceHost {
  const near = sortedIds(doc.walls)
    .map((id) => doc.walls[id] as Doc["walls"][string])
    .filter((wall) => wall.kind !== "demolish")
    .map((wall) => ({
      wall,
      gap: pointSegmentDistance(at, wall.a, wall.b) - wall.thickness / 2,
    }))
    .sort((a, b) => a.gap - b.gap)[0];
  if (near === undefined || near.gap > WALL_PULL) {
    return { on: service === "exhaust" ? "ceiling" : "floor", at: cleanPt(at) };
  }
  // Tocado justo en el muro no se sabe por qué lado sale: vale el del equipo.
  return besideDoor(
    doc,
    onWall(near.wall, at, near.gap <= 0 && equipment ? equipment.position : at),
  );
}

function onWall(wall: Doc["walls"][string], at: Point, from: Point): ServiceHost {
  const dir = unit(sub(wall.b, wall.a));
  const offset = Math.min(wallLength(wall), Math.max(0, dot(sub(at, wall.a), dir)));
  const side = dot(sub(from, wall.a), leftNormal(dir)) >= 0 ? "left" : "right";
  return { on: "wall", wall_id: wall.id, offset: clean(offset), side };
}

/** Lo que ocupa una puerta o un paso en su muro. Bajo una ventana sí puede ir un punto. */
function doorAt(
  doc: Doc,
  wallId: string,
  offset: number,
): { start: number; end: number } | undefined {
  return Object.values(doc.openings)
    .filter((opening) => opening.wall_id === wallId && opening.type !== "window")
    .map((opening) => ({ start: opening.offset, end: opening.offset + opening.width }))
    .find(({ start, end }) => offset > start && offset < end);
}

/** Un punto no puede quedar en el aire de una puerta: va al costado más cercano. */
function besideDoor(doc: Doc, host: ServiceHost): ServiceHost {
  if (host.on !== "wall") return host;
  const door = doorAt(doc, host.wall_id, host.offset);
  if (door === undefined) return host;
  const length = wallLength(doc.walls[host.wall_id] as Doc["walls"][string]);
  const [free] = [door.start - DOOR_GAP, door.end + DOOR_GAP]
    .filter((at) => at >= 0 && at <= length && doorAt(doc, host.wall_id, at) === undefined)
    .sort((a, b) => Math.abs(a - host.offset) - Math.abs(b - host.offset));
  return free === undefined
    ? stop("Ahí hay una puerta: elija otro lugar.")
    : { ...host, offset: clean(free) };
}

/** En un muro que ya se eligió: donde dijo o, si no, lo más al medio que haya libre. */
function hostOn(doc: Doc, wall: Doc["walls"][string], along: number | undefined): ServiceHost {
  if (wall.kind === "demolish") stop("Ese muro se va a demoler: ahí no puede ir.");
  const length = wallLength(wall);
  const host = (offset: number): Extract<ServiceHost, { on: "wall" }> => ({
    on: "wall",
    wall_id: wall.id,
    offset: clean(offset),
    side: innerSide(doc, wall, offset),
  });
  if (along !== undefined) {
    return host(freeSpot(doc, wall, along));
  }
  const taken = pointsOn(doc, wall.id).map((point) => point.host.offset);
  const spots: number[] = [];
  for (let step = 0; step * SLOT < length / 2; step += 1) {
    spots.push(length / 2 + step * SLOT, length / 2 - step * SLOT);
  }
  const free = spots.filter((spot) => doorAt(doc, wall.id, spot) === undefined);
  const best = free.find((spot) => taken.every((other) => Math.abs(other - spot) > SLOT * 0.6));
  const spot = best ?? free[0] ?? stop("Ese muro es todo puerta: elija otro lugar.");
  return host(spot);
}

/** Ese lugar del muro, si hay muro y no una puerta. */
export function freeSpot(doc: Doc, wall: Doc["walls"][string], along: number): number {
  const length = wallLength(wall);
  if (along < 0 || along > length) {
    stop(`El muro mide ${human(length)} de largo: ahí ya no hay muro.`);
  }
  if (doorAt(doc, wall.id, along)) stop("Ahí hay una puerta: elija otro lugar.");
  return along;
}

type OnWall = ServicePoint & { host: Extract<ServiceHost, { on: "wall" }> };

/** Lo que hay en un muro, de su punta `a` a su punta `b`. Es la única lista: la ficha lee esta. */
export const pointsOn = (doc: Doc, wallId: string): OnWall[] =>
  Object.values(servicesOf(doc))
    .filter((point): point is OnWall => point.host.on === "wall" && point.host.wall_id === wallId)
    .sort((p, q) => p.host.offset - q.host.offset || (p.id < q.id ? -1 : 1));

/** De frente a esa cara, desde el recinto, ¿la punta `a` queda a la izquierda? */
export const startsLeft = (side: "left" | "right"): boolean => side === "left";

/** La cara del muro que da a un recinto. Entre dos recintos, la del más chico: ahí va el artefacto. */
export function innerSide(doc: Doc, wall: Doc["walls"][string], offset: number): "left" | "right" {
  const dir = unit(sub(wall.b, wall.a));
  const normal = leftNormal(dir);
  const at = addPt(wall.a, scale(dir, offset));
  const [room] = interiorRooms(doc)
    .flatMap(({ area_m2, sides }) =>
      sides
        .filter(
          (side) => side.wall_ids.includes(wall.id) && Math.abs(dot(side.inward, normal)) > 0.9,
        )
        .map((side) => ({
          area_m2,
          gap: pointSegmentDistance(at, side.a, side.b),
          left: dot(side.inward, normal) > 0,
        })),
    )
    .filter(({ gap }) => gap <= wall.thickness)
    .sort((a, b) => a.area_m2 - b.area_m2);
  return room === undefined || room.left ? "left" : "right";
}

/** Lugar de siempre junto a un equipo. Es un supuesto y queda marcado así. */
function hostFor(doc: Doc, service: ServicePoint["service"], equipment: Equipment): ServiceHost {
  const { position, rotation, footprint } = equipment;
  if (service === "exhaust") return { on: "ceiling", at: cleanPt(position) };
  const back = rotateVec({ x: 0, y: -1 }, rotation);
  const side = rotateVec({ x: 1, y: 0 }, rotation);
  const wall = service === "drain" ? undefined : wallBehind(doc, equipment, back);
  const depth = service === "drain" ? footprint.d / 2 - DRAIN_IN : footprint.d / 2;
  const taken = Object.values(servicesOf(doc)).flatMap(
    (point) => servicePlace(doc, point)?.at ?? [],
  );
  const reach = Math.max(0, footprint.w / 2 - 50);
  const spots = [0, 1, -1, 2, -2, 3, -3, 4, -4]
    .map((step) => step * SLOT)
    .filter((shift) => Math.abs(shift) <= reach)
    .map((shift): { host: ServiceHost; at: Point } => {
      const at = addPt(position, addPt(scale(back, Math.max(0, depth)), scale(side, shift)));
      if (wall === undefined) return { host: { on: "floor", at: cleanPt(at) }, at };
      const host = besideDoor(doc, onWall(wall, at, position));
      return { host, at: servicePlace(doc, { host } as ServicePoint)?.at ?? at };
    });
  const free = spots.find(({ at }) => taken.every((other) => dist(other, at) > SLOT * 0.6));
  return (free ?? (spots[0] as (typeof spots)[number])).host;
}

/** El muro que tiene a la espalda. */
function wallBehind(
  doc: Doc,
  { position, footprint }: Equipment,
  back: Point,
): Doc["walls"][string] | undefined {
  return sortedIds(doc.walls)
    .map((id) => doc.walls[id] as Doc["walls"][string])
    .filter((wall) => wall.kind !== "demolish")
    .flatMap((wall) => {
      const dir = unit(sub(wall.b, wall.a));
      const normal = leftNormal(dir);
      const facing = dot(back, normal);
      if (Math.abs(facing) < 0.7) return [];
      const run = dot(sub(wall.a, position), normal) / facing;
      const along = dot(sub(addPt(position, scale(back, run)), wall.a), dir);
      const gap = run - wall.thickness / 2 / Math.abs(facing) - footprint.d / 2;
      if (run <= 0 || gap > BEHIND || along < 0 || along > wallLength(wall)) return [];
      return [{ wall, run }];
    })
    .sort((a, b) => a.run - b.run)[0]?.wall;
}

/** Hacia dónde corre una canaleta: como lo dijo o, si no, a lo largo del equipo o del muro cercano. */
function channelDir(
  { doc, frame }: Ask,
  { run }: NonNullable<AddService["channel"]>,
  equipment: Equipment | undefined,
  at: Point,
): Point {
  if (run) return run === "across" ? frame.right : frame.up;
  if (equipment) return rotateVec({ x: 1, y: 0 }, equipment.rotation);
  const [near] = Object.values(doc.walls).sort(
    (p, q) => pointSegmentDistance(at, p.a, p.b) - pointSegmentDistance(at, q.a, q.b),
  );
  return near ? unit(sub(near.b, near.a)) : { x: 1, y: 0 };
}

// ---------- Conectar y pedir ----------

export function linkService({ doc }: Ask, command: CommandOf<"link_service">): Draft {
  const { id, equipment_id, on } = command;
  const point = own(servicesOf(doc), id);
  if (point === undefined) stop("Eso no es un punto de una instalación.");
  if (!own(doc.equipment, equipment_id)) stop("Ese equipo ya no está en el plano.");
  const rest = point.equipment_ids.filter((item) => item !== equipment_id);
  const [name, whom] = [nameOf(doc, id), nameOf(doc, equipment_id)];
  return {
    ops: [
      {
        op: "service.set",
        id,
        patch: { equipment_ids: on ? [...point.equipment_ids, equipment_id].filter(unique) : rest },
      },
    ],
    said: on ? `Conecté ${name} ${toThe(whom)}.` : `Desconecté ${name} ${of(whom)}.`,
  };
}

const unique = <T>(item: T, index: number, all: readonly T[]): boolean =>
  all.indexOf(item) === index;

export function setNeed({ doc }: Ask, command: CommandOf<"set_need">): Draft {
  const { id, service, needed, value, source } = command;
  const equipment = own(doc.equipment, id);
  if (equipment === undefined) stop(`${capital(nameOf(doc, id))} no es un equipo.`);
  const { name } = SERVICES[service];
  const known = value === undefined ? "" : `, ${value}`;
  const said = needed
    ? `Anoté que ${nameOf(doc, id)} necesita ${name}${known}.${source === undefined ? " Queda como provisional hasta que tenga una fuente." : ""}`
    : `Anoté que ${nameOf(doc, id)} no necesita ${name}.`;
  const next = {
    service,
    needed,
    ...(value === undefined ? {} : { value }),
    ...(source === undefined ? {} : { source }),
  };
  return {
    ops: [{ op: "equipment.set", id, patch: { needs: withNeed(equipment.needs, next) } }],
    said,
  };
}

// ---------- Mover y medir ----------

/** Quien lo puso en su lugar a propósito ya no lo está suponiendo. */
const sure = (doc: Doc, id: string, field: string): Op[] =>
  Object.hasOwn(doc.facts, `${id}.${field}`)
    ? [{ op: "fact.set", key: `${id}.${field}`, fact: null }]
    : [];

/** Punto medio de una canaleta; un punto suelto, su propio lugar. */
export function serviceCenter(doc: Doc, id: string): Point | undefined {
  const point = own(servicesOf(doc), id);
  const place = point && servicePlace(doc, point);
  return place && (place.to ? scale(addPt(place.at, place.to), 0.5) : place.at);
}

export function dragService(
  { doc }: Ask,
  command: CommandOf<"move_to">,
  point: ServicePoint,
): Draft {
  const { id, at } = command;
  const said = `Moví ${nameOf(doc, id)}.`;
  const center = serviceCenter(doc, id);
  if (center === undefined) stop("Ese punto apunta a un muro que ya no está.");
  if (point.run) return { ops: slideRun(doc, point, sub(at, center)), said };
  const first = point.equipment_ids[0];
  const next = hostAt(doc, point.service, at, first ? own(doc.equipment, first) : undefined);
  // La altura es del punto, no del muro: si pasa a otro, la conserva.
  const z = point.host.on === "wall" ? point.host.z : undefined;
  const host = next.on === "wall" && z !== undefined ? { ...next, z } : next;
  return { ops: [{ op: "service.set", id, patch: { host } }, ...sure(doc, id, "host")], said };
}

function slideRun(doc: Doc, { id, host, run }: ServicePoint, by: Point): Op[] {
  if (host.on === "wall" || run === undefined) return [];
  const move = (p: Point): Pt => cleanPt(addPt(p, by));
  const patch = {
    host: { ...host, at: move(host.at) },
    run: { ...run, to: move(run.to) },
  };
  return [{ op: "service.set", id, patch }, ...sure(doc, id, "host")];
}

export function moveServiceBy(
  { doc, frame }: Ask,
  { id, direction, mm }: CommandOf<"move_by">,
  point: ServicePoint,
): Draft {
  const { host } = point;
  const said = `Corrí ${nameOf(doc, id)} ${human(mm)} ${directionWords(frame, direction)}.`;
  if (isVertical(frame, direction)) {
    if (host.on !== "wall") stop(`${capital(nameOf(doc, id))} no va en un muro: no sube ni baja.`);
    if (host.z === undefined)
      stop("Todavía no sé a qué altura está. Dígame a cuánto queda del piso.");
    const z = clean(host.z + (direction === "up" ? mm : -mm));
    if (z < 0) stop("Quedaría bajo el piso.");
    return {
      ops: [{ op: "service.set", id, patch: { host: { ...host, z: heightOrStop(z) } } }],
      said,
    };
  }
  if (host.on !== "wall") {
    const by = scale(alignedVector(frame, direction, { x: 1, y: 0 }), mm);
    if (point.run) return { ops: slideRun(doc, point, by), said };
    const next = { ...host, at: cleanPt(addPt(host.at, by)) };
    return {
      ops: [{ op: "service.set", id, patch: { host: next } }, ...sure(doc, id, "host")],
      said,
    };
  }
  const wall = own(doc.walls, host.wall_id);
  if (wall === undefined) stop("Ese punto apunta a un muro que ya no está.");
  const dir = unit(sub(wall.b, wall.a));
  const along = dot(alignedVector(frame, direction, dir), dir);
  if (Math.abs(along) < 0.35) {
    stop(`${capital(nameOf(doc, id))} va en el muro: solo corre a lo largo de él.`);
  }
  const offset = clean(host.offset + Math.sign(along) * mm);
  if (offset < 0 || offset > wallLength(wall)) stop("No se puede: se saldría del muro.");
  if (doorAt(doc, wall.id, offset)) stop("No se puede: quedaría en una puerta.");
  return {
    ops: [
      { op: "service.set", id, patch: { host: { ...host, offset } } },
      ...sure(doc, id, "host"),
    ],
    said,
  };
}

/** Altura de un punto de muro, o largo y ancho de una canaleta. `null`: no tiene esa medida. */
export function resizeService(
  { doc }: Ask,
  { id, dimension, mm }: CommandOf<"resize">,
  { host, run }: ServicePoint,
): Draft | null {
  const name = capital(nameOf(doc, id));
  if (dimension === "height" && host.on === "wall") {
    return {
      ops: [{ op: "service.set", id, patch: { host: { ...host, z: heightOrStop(mm) } } }],
      said: `${name} ahora está a ${human(mm)} del piso.`,
    };
  }
  if (run === undefined || host.on === "wall") return null;
  if (dimension === "width") {
    return {
      ops: [
        { op: "service.set", id, patch: { run: { ...run, width: mm } } },
        ...sure(doc, id, "run"),
      ],
      said: `${name} ahora mide ${human(mm)} de ancho.`,
    };
  }
  if (dimension !== "length") return null;
  const middle = scale(addPt(host.at, run.to), 0.5);
  const half = scale(unit(sub(run.to, host.at)), mm / 2);
  const patch = {
    host: { ...host, at: cleanPt(sub(middle, half)) },
    run: { ...run, to: cleanPt(addPt(middle, half)) },
  };
  return {
    ops: [{ op: "service.set", id, patch }, ...sure(doc, id, "run")],
    said: `${name} ahora mide ${human(mm)} de largo.`,
  };
}

/** Gira una canaleta en torno a su medio. */
export function turnService(
  { doc }: Pick<Ask, "doc">,
  id: string,
  by: number,
  point: ServicePoint,
): Draft {
  const { host, run } = point;
  if (host.on === "wall" || run === undefined) stop(`No hace falta girar ${nameOf(doc, id)}.`);
  const middle = scale(addPt(host.at, run.to), 0.5);
  const turn = (p: Point): Pt => cleanPt(addPt(middle, rotateVec(sub(p, middle), by)));
  const patch = { host: { ...host, at: turn(host.at) }, run: { ...run, to: turn(run.to) } };
  return { ops: [{ op: "service.set", id, patch }], said: "Giré la canaleta." };
}
