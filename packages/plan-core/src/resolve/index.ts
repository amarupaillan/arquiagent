import type { Command, CommandOption, Resolved, View } from "@arquiagent/plan-contract";

import {
  completeDoc,
  type Doc,
  docsEqual,
  ENTITY_COLLECTIONS,
  holdsId,
  sortedIds,
} from "../doc.ts";
import {
  add,
  dist,
  dot,
  leftNormal,
  type Point,
  pointSegmentDistance,
  scale,
  wallLength,
} from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { human, nameOf } from "../names.ts";
import { addWall } from "./add-wall.ts";
import { align, distribute, rotate } from "./arrange.ts";
export { pieceCenter } from "./arrange.ts";
import { axesOf, bodyOf, own, placeOps } from "./body.ts";
import { setCeiling } from "./ceilings.ts";
import { setComponent } from "./component.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { remove, replace, setEdge, setState } from "./edit.ts";
import { askAcross, setFloor } from "./floor.ts";
import { moveBy } from "./move.ts";
import { moveTo } from "./move-to.ts";
import { leftHanging, setPart } from "./part.ts";
import { resize } from "./resize.ts";
import { addService, linkService, servicesOf, setNeed } from "./services.ts";
import { snapTo } from "./snap.ts";
import { option, Stop, stop } from "./stop.ts";
import { tryOps } from "./trial.ts";
import { alignedVector, directionWords, floorVector, frameOf, isVertical } from "./view.ts";

/**
 * Convierte una orden relativa ("córrela 50 a la derecha") en operaciones exactas, en una pregunta
 * o en un error que se le puede mostrar a la persona. Nunca adivina y no modifica `doc`.
 *
 * Las operaciones que devuelve ya se probaron sobre una copia: se aplican sin error y no dejan
 * ningún problema nuevo de los que impiden construir. `ops` vacío: ya estaba como se pidió.
 */
export function resolveCommand(source: Doc, command: Command, view: View): Resolved {
  const resolved = resolveOnce(source, command, view);
  if (resolved.kind !== "question") return resolved;
  // Se saca lo que no se va a poder hacer mientras queden al menos dos para elegir. Si no, se dejan
  // todas: con una sola, la persona no sabría por qué falta la que quería.
  const options = resolved.options.filter(
    (item) => resolveOnce(source, item.command, view).kind !== "error",
  );
  return options.length < 2 ? resolved : { ...resolved, options };
}

function resolveOnce(source: Doc, command: Command, view: View): Resolved {
  const doc = completeDoc(source);
  const frame = frameOf(view);
  const upIsVertical = frame.upIsVertical && hangs(doc, command);
  const context: Ask = { doc, frame: { ...frame, upIsVertical } };
  try {
    checkIds(context.doc, command);
    return finish(context, command, draftOf(context, command));
  } catch (error) {
    if (error instanceof Stop) return error.resolved;
    throw error;
  }
}

/**
 * Solo sube y baja lo que está colgado o en alto. Un refrigerador, una puerta o un muro se corren por
 * el piso aunque se les mire de frente: si no, la misma flecha cambiaría de sentido al girar la vista.
 */
function hangs(doc: Doc, command: Command): boolean {
  if (command.verb !== "move_by") return true;
  const { id } = command;
  if (own(doc.soffits, id)) return true;
  if (own(servicesOf(doc), id)) return doc.services?.[id]?.host.on === "wall";
  if (own(doc.openings, id)) return doc.openings[id]?.type === "window";
  return ((own(doc.equipment, id) ?? own(doc.elements, id))?.base_z ?? 0) > 0;
}

function draftOf(context: Ask, command: Command): Draft {
  switch (command.verb) {
    case "move_by":
      return moveBy(context, command);
    case "move_to":
      return moveTo(context, command);
    case "snap_to":
      return snapTo(context, command);
    case "set_edge":
      return setEdge(context, command);
    case "align":
      return align(context, command);
    case "rotate":
      return rotate(context, command);
    case "resize":
      return resize(context, command);
    case "distribute":
      return distribute(context, command);
    case "delete":
      return remove(context, command);
    case "set_state":
      return setState(context, command);
    case "set_part":
      return setPart(context, command);
    case "set_component":
      return setComponent(context, command);
    case "replace":
      return replace(context, command);
    case "set_ceiling":
      return setCeiling(context, command);
    case "add_wall":
      return addWall(context, command);
    case "add_service":
      return addService(context, command);
    case "link_service":
      return linkService(context, command);
    case "set_need":
      return setNeed(context, command);
    case "set_floor":
      return setFloor(context, command);
    case "raw": {
      const count = command.ops.length;
      const said = count === 1 ? "Hice el cambio." : `Hice ${count} cambios en el plano.`;
      return { ops: command.ops, said };
    }
  }
}

function checkIds(doc: Doc, command: Command): void {
  const ids = "id" in command ? [command.id] : command.verb === "distribute" ? command.ids : [];
  for (const id of ids) {
    if (!ENTITY_COLLECTIONS.some((name) => holdsId(doc, name, id))) {
      stop("Eso ya no está en el plano.");
    }
  }
}

function finish(context: Ask, command: Command, { ops, said }: Draft): Resolved {
  const { doc } = context;
  const trial = tryOps(doc, ops);
  if (!trial.ok) return blocked(context, command, trial.message);
  if (docsEqual(trial.after, doc)) {
    return { kind: "ops", ops: [], said: "Ya está así: no cambié nada." };
  }
  const across = trial.fresh
    .filter((warning) => warning.code === "EQUIPMENT_ACROSS_LEVELS")
    .flatMap((warning) => warning.ids);
  // `raw` es la respuesta a esta misma pregunta, o viene de quien ya decidió.
  if (across.length > 0 && command.verb !== "raw") {
    askAcross(doc, trial.after, across, ops);
  }
  const uneven = across.map(
    (id) => `Ojo: ${nameOf(trial.after, id)} queda parte arriba y parte abajo.`,
  );
  const doors = trial.fresh.filter((warning) => warning.code === "DOOR_BLOCKED_BY_EQUIPMENT");
  const extra = doors.length > 0 ? ["Ojo: ahora hay algo que estorba en una puerta."] : [];
  const loose = leftHanging(doc, trial.after).map(
    (id) => `Ojo: ${nameOf(doc, id)} va en voladizo y quedó lejos del muro.`,
  );
  return {
    kind: "ops",
    ops,
    said: [
      said,
      ...trial.notices,
      ...extra,
      ...loose,
      ...uneven,
      ...pushedPoints(doc, trial.after),
      ...leftBehind(doc, trial.after),
    ].join(" "),
  };
}

/** Un cambio que no se puede hacer. Si hay algo parecido que sí cabe, se ofrece; nunca se hace solo. */
function blocked(context: Ask, command: Command, message: string): Resolved {
  const { frame } = context;
  if (command.verb !== "move_by" || isVertical(frame, command.direction)) {
    return { kind: "error", message };
  }
  const options: CommandOption[] = [];
  const room = roomToMove(context, command);
  if (room >= 10) {
    const direction = directionWords(frame, command.direction);
    options.push(option(`Sí, ${human(room)} ${direction}`, { ...command, mm: room }));
  }
  const sideways = otherAxis(context, command);
  if (sideways) options.push(sideways);
  if (options.length === 0) return { kind: "error", message };
  const text = room >= 10 ? "¿Lo muevo solo hasta donde cabe?" : "¿Lo muevo para el otro lado?";
  return { kind: "question", text: `${message} ${text}`, options };
}

/** Parte de lo pedido que tiene que ir por el otro eje para ofrecerlo: unos 30° de diferencia. */
const SIDEWAYS = 0.45;

/**
 * En 3D, mirando casi en diagonal, "a la derecha" puede ser cualquiera de los dos ejes de la pieza.
 * Si el que más se parece no cabe, se ofrece el otro.
 */
function otherAxis(context: Ask, command: CommandOf<"move_by">): CommandOption | null {
  const { doc, frame } = context;
  const body = bodyOf(doc, command.id);
  if (!frame.scene || body === undefined) return null;
  const wanted = floorVector(frame, command.direction);
  const taken = alignedVector(frame, command.direction, axesOf(body.rotation)[0]);
  const side = leftNormal(taken);
  const along = dot(side, wanted);
  if (Math.abs(along) < SIDEWAYS) return null;
  const shift = scale(side, Math.sign(along) * command.mm);
  const ops = placeOps(doc, body, add(body.center, shift));
  if (!tryOps(doc, ops).ok) return null;
  const words = dot(shift, frame.up) > 0 ? "hacia el fondo" : "hacia usted";
  return option(`Sí, ${human(command.mm)} ${words}`, { verb: "raw", ops });
}

/** Mayor distancia, en mm enteros, que se puede mover sin problemas. */
function roomToMove(context: Ask, command: CommandOf<"move_by">): number {
  const fits = (mm: number): boolean => {
    try {
      return tryOps(context.doc, moveBy(context, { ...command, mm }).ops).ok;
    } catch (error) {
      if (error instanceof Stop) return false;
      throw error;
    }
  };
  if (command.mm <= 0) return 0;
  let [low, high] = [0, Math.floor(command.mm)];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** Puntos que no pudieron quedar donde estaban, porque su muro ya no llega hasta ahí. */
function pushedPoints(doc: Doc, after: Doc): string[] {
  return sortedIds(after.services ?? {}).flatMap((id) => {
    const [was, now] = [doc.services?.[id], after.services?.[id]];
    if (was?.host.on !== "wall" || now?.host.on !== "wall") return [];
    const [before, wall] = [doc.walls[was.host.wall_id], after.walls[now.host.wall_id]];
    if (!before || !wall || was.host.wall_id !== now.host.wall_id) return [];
    const atEnd = now.host.offset < 1 || now.host.offset > wallLength(wall) - 1;
    const already = was.host.offset < 1 || was.host.offset > wallLength(before) - 1;
    return atEnd && !already
      ? [`Ojo: ${nameOf(after, id)} quedó en la punta de su muro, que ahora es más corto.`]
      : [];
  });
}

/** Un desnivel que llegaba hasta un muro que se corrió no lo sigue: queda una franja sin él. */
function leftBehind(doc: Doc, after: Doc): string[] {
  const levels = doc.floor_levels ?? {};
  if (
    Object.keys(levels).length === 0 ||
    Object.values(doc.walls).every((w) => {
      const now = after.walls[w.id];
      return now !== undefined && dist(now.a, w.a) < 1 && dist(now.b, w.b) < 1;
    })
  ) {
    return [];
  }
  const touching = (plan: Doc, polygon: readonly Point[]): number => {
    const sides = interiorRooms(plan).flatMap((room) => room.sides);
    // Una esquina toca dos muros: se cuenta cada uno.
    return polygon.flatMap((p) => sides.filter(({ a, b }) => pointSegmentDistance(p, a, b) < 2))
      .length;
  };
  return Object.values(levels).some(({ id, polygon }) => {
    const now = after.floor_levels?.[id];
    return now !== undefined && touching(after, now.polygon) < touching(doc, polygon);
  })
    ? ["Ojo: el desnivel no se corrió con el muro. Revise que llegue hasta donde debe."]
    : [];
}
