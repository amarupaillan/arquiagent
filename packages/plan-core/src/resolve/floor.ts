import {
  type Equipment,
  type FloorLevel,
  type FloorShape,
  LIMITS,
  type Op,
  type Pt,
} from "@arquiagent/ops-schema";
import type { CommandOption, FloorChange, FloorPlace } from "@arquiagent/plan-contract";

import { roomAt } from "../ceiling.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  centroid,
  clean,
  cleanPt,
  dist,
  dot,
  type Point,
  pointInPolygon,
  rotateVec,
  scale,
  signedArea,
  sub,
  unit,
} from "../geometry.ts";
import { interiorRooms, type InteriorRoom } from "../interior.ts";
import { floorSampler, standingOf } from "../levels/floor.ts";
import { spanAlong } from "../levels/shape.ts";
import { levelProblem } from "../levels/zones.ts";
import { capital, human, nameOf } from "../names.ts";
import { listed } from "../services/points.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { serviceCenter, servicesOf } from "./services.ts";
import { ask, option, stop } from "./stop.ts";
import { tryOps } from "./trial.ts";
import { alignedVector, cornerWords, directionWords } from "./view.ts";

type SetFloor = CommandOf<"set_floor">;

/** Alturas de peldaño que se ofrecen cuando no se dijo cuántas gradas son. */
const RISER = { low: 120, high: 200 } as const;

export const levelsOf = (doc: Doc): Record<string, FloorLevel> => doc.floor_levels ?? {};

/** La parte del piso de la que se habla. */
interface Area {
  polygon: Pt[];
  room: InteriorRoom | undefined;
  /** El desnivel que ya está ahí. */
  level?: FloorLevel | undefined;
  /** Es el recinto entero. */
  whole: boolean;
  /** Hacia el lado de la franja. */
  toward?: Point | undefined;
}

export function setFloor(context: Ask, command: SetFloor): Draft {
  const area = areaOf(context, command.at);
  const { to } = command;
  if (to.kind === "flat") return level(context, area, to.mm);
  if (to.kind === "shift") return shift(context, area, to.mm);
  const shape = shapeOf(context, command, area, to);
  const problem = levelProblem({ polygon: area.polygon, shape });
  if (problem !== undefined) stop(problem);
  return { ops: [put(area, shape)], said: saidOf(shape) };
}

const put = ({ level: known, polygon }: Area, shape: FloorShape): Op =>
  known
    ? { op: "floor_level.set", id: known.id, patch: { shape } }
    : { op: "floor_level.add", polygon, shape };

/** "15 cm más arriba". Con 0 vuelve a quedar parejo. */
function level({ doc }: Ask, area: Area, mm: number): Draft {
  const { level: known, whole, room } = area;
  if (mm < LIMITS.floorZMm.min || mm > LIMITS.floorZMm.max) {
    stop(`El piso puede subir o bajar hasta ${human(LIMITS.floorZMm.max)}.`);
  }
  const how = `${human(mm)} más ${mm > 0 ? "arriba" : "abajo"}`;
  const space = whole && room ? spaceIn(doc, room) : undefined;
  if (mm === 0 && whole && room && known === undefined) return evenOut(doc, room, space);
  if (space !== undefined && known === undefined) {
    const { name } = doc.spaces[space] as Doc["spaces"][string];
    return {
      ops: [{ op: "space.set", id: space, patch: { floor_z: mm } }],
      said: `Dejé el piso de ${name} ${how}.`,
    };
  }
  if (mm === 0) {
    if (known === undefined) return { ops: [], said: "Ese piso ya está parejo." };
    return { ops: [{ op: "floor_level.delete", id: known.id }], said: "Dejé el piso parejo." };
  }
  const { kind } = known?.shape ?? { kind: "flat" };
  const lost = kind === "flat" ? "" : ` Ya no tiene ${LOST[kind]}.`;
  return { ops: [put(area, { kind: "flat", z: mm })], said: `Dejé ese piso ${how}.${lost}` };
}

const LOST = { ramp: "rampa", steps: "gradas", fall: "caída" } as const;

/** El recinto entero, al nivel del resto y sin desniveles adentro. */
function evenOut(doc: Doc, room: InteriorRoom, space: string | undefined): Draft {
  const inside = sortedIds(levelsOf(doc)).filter((id) =>
    pointInPolygon(centroid((levelsOf(doc)[id] as FloorLevel).polygon), room.polygon),
  );
  const raised = space !== undefined && (doc.spaces[space]?.floor_z ?? 0) !== 0;
  const where = space === undefined ? "ese piso" : `el piso de ${doc.spaces[space]?.name}`;
  const count = inside.length;
  if (count === 0 && !raised) return { ops: [], said: "Ese piso ya está parejo." };
  return {
    ops: [
      ...(raised ? [{ op: "space.set", id: space, patch: { floor_z: null } } as const] : []),
      ...inside.map((id): Op => ({ op: "floor_level.delete", id })),
    ],
    said:
      count === 0
        ? `Dejé ${where} al nivel del resto.`
        : `Dejé ${where} parejo: saqué ${count === 1 ? "un desnivel" : `${count} desniveles`}.`,
  };
}

/** "Súbelo 5 cm": desde donde está, sin perder la rampa, las gradas o la caída que tenga. */
function shift(context: Ask, area: Area, mm: number): Draft {
  const { doc } = context;
  const { level: known, whole, room } = area;
  const said = `${mm > 0 ? "Subí" : "Bajé"} ese piso ${human(mm)}.`;
  const space = whole && room ? spaceIn(doc, room) : undefined;
  if (known === undefined) {
    return level(context, area, clean(mm + (space ? (doc.spaces[space]?.floor_z ?? 0) : 0)));
  }
  const { shape } = known;
  if (shape.kind === "flat") {
    const z = clean(shape.z + mm);
    return z === 0 ? level(context, area, 0) : { ops: [put(area, { kind: "flat", z })], said };
  }
  const next: FloorShape =
    shape.kind === "fall"
      ? { ...shape, z: clean(shape.z + mm) }
      : { ...shape, from_z: clean(shape.from_z + mm), to_z: clean(shape.to_z + mm) };
  return { ops: [put(area, next)], said };
}

function saidOf(shape: FloorShape): string {
  const rise = (to: number): string => `${to > 0 ? "sube" : "baja"} ${human(to)}`;
  switch (shape.kind) {
    case "flat":
      return "Cambié la altura del piso.";
    case "ramp":
      return `Puse una rampa que ${rise(shape.to_z - shape.from_z)}.`;
    case "steps": {
      const { count, to_z, from_z } = shape;
      const each = human((to_z - from_z) / count);
      return count === 1
        ? `Puse una grada que ${rise(to_z - from_z)}.`
        : `Puse ${count} gradas de ${each} cada una: en total ${rise(to_z - from_z)}.`;
    }
    case "fall":
      return `Dejé ese piso con una caída de ${percentText(shape.percent)} hacia la canaleta.`;
  }
}

const percentText = (value: number): string => `${String(value).replace(".", ",")} %`;

const spaceIn = (doc: Doc, room: InteriorRoom): string | undefined =>
  sortedIds(doc.spaces).find((id) =>
    pointInPolygon((doc.spaces[id] as Doc["spaces"][string]).anchor, room.polygon),
  );

// ---------- Qué parte ----------

function areaOf({ doc, frame }: Ask, place: FloorPlace): Area {
  const rooms = interiorRooms(doc);
  if (place.kind === "level") {
    const known = own(levelsOf(doc), place.id) ?? stop("Ese desnivel ya no está en el plano.");
    const room = roomAt(rooms, centroid(known.polygon));
    return { polygon: known.polygon, room, level: known, whole: false };
  }
  const room =
    roomAt(rooms, place.at) ??
    stop("Ahí no hay un recinto cerrado: el piso se corta en los muros. Ciérrelos primero.");
  if (place.side === undefined) {
    const polygon = room.polygon.map(cleanPt);
    return { polygon, room, level: sameArea(doc, polygon), whole: true };
  }
  const flat = { ...frame, upIsVertical: false };
  const toward = alignedVector(flat, place.side, longestDir(room));
  const { low, high } = spanAlong(room.polygon, toward);
  const depth = place.depth ?? (high - low) / 2;
  if (depth >= high - low - 1) {
    stop(`Ese recinto mide ${human(high - low)} en ese sentido: la franja lo ocuparía entero.`);
  }
  const polygon = beyond(room.polygon, toward, high - depth).map(cleanPt);
  if (polygon.length < 3 || Math.abs(signedArea(polygon)) < 1)
    stop("Esa parte no tiene superficie.");
  return { polygon, room, level: sameArea(doc, polygon), whole: false, toward };
}

/** El desnivel que ya ocupa justo esa parte: se cambia ese y no se pone otro encima. */
const sameArea = (doc: Doc, polygon: readonly Point[]): FloorLevel | undefined =>
  Object.values(levelsOf(doc)).find(
    (item) =>
      item.polygon.length === polygon.length &&
      item.polygon.every((p) => polygon.some((q) => dist(p, q) < 1)),
  );

const longestDir = (room: InteriorRoom): Point => {
  const [side] = [...room.sides].sort((a, b) => b.length - a.length);
  return side ? unit(sub(side.b, side.a)) : { x: 1, y: 0 };
};

/** La parte de un contorno que queda más allá de `limit` hacia `dir`. */
function beyond(polygon: readonly Point[], dir: Point, limit: number): Point[] {
  return polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length] as Point;
    const [dp, dq] = [dot(p, dir) - limit, dot(q, dir) - limit];
    const cut = (dp > 0 && dq < 0) || (dp < 0 && dq > 0);
    return [...(dp >= 0 ? [p] : []), ...(cut ? [add(p, scale(sub(q, p), dp / (dp - dq)))] : [])];
  });
}

// ---------- Rampas, gradas y caídas ----------

function shapeOf(
  context: Ask,
  command: SetFloor,
  area: Area,
  to: Exclude<FloorChange, { kind: "flat" | "shift" }>,
): FloorShape {
  if (to.kind === "fall") return fall(context, command, area, to);
  if (to.mm === 0) stop("Dígame cuánto sube o cuánto baja.");
  if (Math.abs(to.mm) > LIMITS.floorZMm.max) stop(`${human(to.mm)} es demasiado para el piso.`);
  const dir = direction(context, command, area, to);
  const dir_deg = clean(((Math.atan2(dir.y, dir.x) * 180) / Math.PI + 360) % 360);
  const rise = { from_z: 0, to_z: to.mm, dir_deg };
  if (to.kind === "ramp") return { kind: "ramp", ...rise };
  const count = to.count ?? askCount(command, to);
  if (count > LIMITS.stepCount.max)
    stop(`Son demasiadas gradas: van hasta ${LIMITS.stepCount.max}.`);
  return { kind: "steps", ...rise, count };
}

/** Hacia dónde sube: lo que dijo; si no, hacia el lado de la franja; si ya había una, igual que antes. */
function direction(
  { frame }: Ask,
  command: SetFloor,
  area: Area,
  to: Extract<FloorChange, { kind: "ramp" | "steps" }>,
): Point {
  const flat = { ...frame, upIsVertical: false };
  const axis = area.room ? longestDir(area.room) : { x: 1, y: 0 };
  if (to.toward) return alignedVector(flat, to.toward, axis);
  if (area.toward) return area.toward;
  const known = area.level?.shape;
  if (known?.kind === "ramp" || known?.kind === "steps") {
    return rotateVec({ x: 1, y: 0 }, known.dir_deg);
  }
  ask(
    to.mm > 0 ? "¿Hacia dónde sube?" : "¿Hacia dónde baja?",
    (["right", "left", "up", "down"] as const).map((toward) =>
      option(capitalWords(directionWords(flat, toward)), { ...command, to: { ...to, toward } }),
    ),
  );
}

const capitalWords = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Con una sola cantidad razonable no hay nada que preguntar. */
function askCount(command: SetFloor, to: Extract<FloorChange, { kind: "steps" }>): number {
  const rise = Math.abs(to.mm);
  const counts: number[] = [];
  for (let n = 1; n <= LIMITS.stepCount.max; n += 1) {
    if (rise / n >= RISER.low && rise / n <= RISER.high) counts.push(n);
  }
  const [first = 1, second] = counts;
  if (second === undefined) return first;
  return ask(
    "¿Cuántas gradas son?",
    counts
      .slice(0, 4)
      .map((count) =>
        option(`${count} de ${human(rise / count)}`, { ...command, to: { ...to, count } }),
      ),
  );
}

function fall(
  { doc, frame }: Ask,
  command: SetFloor,
  area: Area,
  to: Extract<FloorChange, { kind: "fall" }>,
): FloorShape {
  const channels = Object.values(servicesOf(doc)).filter((point) => point.run !== undefined);
  const known = area.level?.shape;
  const before = known?.kind === "fall" ? known : undefined;
  const here = channels.filter((point) => {
    const center = serviceCenter(doc, point.id);
    return center !== undefined && pointInPolygon(center, area.polygon);
  });
  const chosen = to.service_id ?? before?.service_id;
  if (chosen === undefined && here.length > 1) {
    const middle = centroid(area.polygon);
    ask(
      "¿Hacia cuál canaleta cae el piso?",
      here.map(({ id }): CommandOption => {
        const center = serviceCenter(doc, id) as Point;
        return option(`La ${cornerWords(frame, sub(center, middle))}`, {
          ...command,
          to: { ...to, service_id: id },
        });
      }),
    );
  }
  const channel = channels.find((point) => point.id === (chosen ?? here[0]?.id));
  if (channel === undefined) {
    stop("El piso cae hacia una canaleta, y ahí no hay ninguna. Ponga primero la canaleta.");
  }
  const percent = to.percent ?? before?.percent;
  if (percent === undefined) {
    return ask(
      "¿Cuánto cae el piso?",
      [1, 1.5, 2].map((value) =>
        option(percentText(value), { ...command, to: { ...to, percent: value } }),
      ),
    );
  }
  const { min, max } = LIMITS.fallPercent;
  if (percent < min || percent > max) {
    stop(
      `Una caída de ${percentText(percent)} no se puede: tiene que estar entre ${percentText(min)} y ${percentText(max)}.`,
    );
  }
  const z = known?.kind === "flat" || known?.kind === "fall" ? known.z : 0;
  return { kind: "fall", z, percent, service_id: channel.id };
}

// ---------- Equipos entre dos pisos ----------

const SEARCH_MM = 1500;
const SEARCH_STEP = 10;
/** Lugares que se prueban de verdad por cada lado: cada uno revisa el plano completo. */
const TRIES = 12;

/** Un equipo no puede quedar mitad arriba y mitad abajo sin que alguien lo decida. */
export function askAcross(doc: Doc, after: Doc, ids: readonly string[], ops: Op[]): never {
  const words = listed(ids.map((id) => nameOf(after, id)));
  const many = ids.length > 1;
  const place = (side: "high" | "low"): Op[] | undefined => {
    const moves: Op[] = [];
    // Con muchos equipos no se busca lugar para cada uno: demora y casi nunca caben todos.
    if (ids.length > MOST_MOVED) return undefined;
    for (const id of ids) {
      const move = onOneFloor(doc, after, id, [...ops, ...moves], side);
      if (move === undefined) return undefined;
      moves.push(move);
    }
    return moves;
  };
  const [high, low] = [place("high"), place("low")];
  const all = many ? "Todos" : "Todo";
  ask(
    `${capital(words)} ${many ? "quedan" : "queda"} parte arriba y parte abajo. ¿Cómo ${many ? "van" : "va"}?`,
    [
      ...(high ? [option(`${all} en la parte alta`, { verb: "raw", ops: [...ops, ...high] })] : []),
      ...(low ? [option(`${all} en la parte baja`, { verb: "raw", ops: [...ops, ...low] })] : []),
      option("Así, con patas niveladoras", { verb: "raw", ops }),
    ],
  );
}

const MOST_MOVED = 3;

/** El lugar más cercano en que queda entero en un solo piso. */
function onOneFloor(
  doc: Doc,
  after: Doc,
  id: string,
  ops: readonly Op[],
  side: "high" | "low",
): Op | undefined {
  const equipment = after.equipment[id] as Equipment;
  const sample = floorSampler(after);
  const now = standingOf(sample, equipment);
  let tries = 0;
  for (let mm = SEARCH_STEP; mm <= SEARCH_MM; mm += SEARCH_STEP) {
    for (const turn of [0, 90, 180, 270]) {
      const by = scale(rotateVec({ x: 1, y: 0 }, equipment.rotation + turn), mm);
      const position = cleanPt(add(equipment.position, by));
      const there = standingOf(sample, { ...equipment, position });
      const right = side === "high" ? there.low >= now.z - 1 : there.z <= now.low + 1;
      if (there.across || !right) continue;
      const move: Op = { op: "equipment.move", id, position };
      if (tryOps(doc, [...ops, move]).ok) return move;
      tries += 1;
      if (tries >= TRIES) return undefined;
    }
  }
  return undefined;
}
