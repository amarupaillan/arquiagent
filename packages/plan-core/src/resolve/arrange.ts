import type { Op, Opening, Wall } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";

import type { Doc } from "../doc.ts";
import { add, clean, cross, dot, leftNormal, type Point, scale, sub, unit } from "../geometry.ts";
import { clearance, solveFaces } from "../attach.ts";
import { capital, human, nameOf } from "../names.ts";
import { axesOf, type Body, bodyOf, own, placeOps, reach, relativeOutline } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { moveWallOps } from "./move-wall.ts";
import { freeSpan, openingCenter, openingMove, slideOpening, wallOf } from "./openings.ts";
import { sideOfWall, touchedWalls } from "./sides.ts";
import { serviceCenter, servicesOf, turnService } from "./services.ts";
import { ask, option, stop } from "./stop.ts";
import { directionWords, type Frame, nearestDirection } from "./view.ts";

// ---------- Alinear ----------

/**
 * Centro de una pieza, un vano o un muro: el que mueve `snap_to` cuando el destino es un punto. El de
 * una cenefa es el de su superficie; el de un recorrido, el promedio de sus puntos.
 */
export function pieceCenter(doc: Doc, id: string): Point | undefined {
  const wall = own(doc.walls, id);
  if (wall) return scale(add(wall.a, wall.b), 0.5);
  const opening = own(doc.openings, id);
  if (opening) return openingCenter(doc, opening);
  return bodyOf(doc, id)?.center ?? serviceCenter(doc, id);
}

/**
 * Pone el centro de una pieza en línea con el de otra. Lo que está contra un muro corre a lo largo de
 * él; lo suelto, a lo largo del muro de la referencia o por el eje en que ya casi está alineado.
 */
export function align(context: Ask, command: CommandOf<"align">): Draft {
  const { doc, frame } = context;
  const { id, with_id, axis = "center" } = command;
  if (id === with_id) stop("Una pieza no se puede alinear consigo misma.");
  const [name, other] = [nameOf(doc, id), nameOf(doc, with_id)];
  const goal = pieceCenter(doc, with_id) ?? stop(`No se puede alinear con ${other}.`);
  const wall = own(doc.walls, id);
  if (wall) return alignWall(doc, wall, goal, own(doc.walls, with_id));
  const opening = own(doc.openings, id);
  if (opening) return slideOpening(doc, opening, goal, `en línea con ${other}`);
  const body = bodyOf(doc, id);
  if (body === undefined) stop(`No se puede mover ${name}.`);

  const gap = sub(goal, body.center);
  let shift: Point;
  if (axis === "x") shift = { x: gap.x, y: 0 };
  else if (axis === "y") shift = { x: 0, y: gap.y };
  else {
    const guide = guideDir(doc, body, with_id);
    if (guide) shift = scale(guide, dot(gap, guide));
    else {
      const [first, second] = axesOf(body.rotation).map((dir) => scale(dir, dot(gap, dir)));
      const [p, q] = [first as Point, second as Point];
      const [short, long] = Math.hypot(p.x, p.y) <= Math.hypot(q.x, q.y) ? [p, q] : [q, p];
      if (Math.hypot(long.x, long.y) <= 1.2 * Math.hypot(short.x, short.y)) {
        // Las piezas derechas corren por un eje del plano; las giradas, por el suyo.
        const along = (v: Point): Command =>
          Math.min(Math.abs(v.x), Math.abs(v.y)) < 1e-6
            ? { ...command, axis: Math.abs(v.x) > Math.abs(v.y) ? "x" : "y" }
            : { verb: "raw", ops: placeOps(doc, body, add(body.center, v)) };
        ask(
          `¿Cómo alineo ${name} con ${other}?`,
          [short, long].map((v) =>
            option(`Corriendo ${human(Math.hypot(v.x, v.y))} ${wayWords(frame, v)}`, along(v)),
          ),
        );
      }
      shift = short;
    }
  }
  return {
    ops: placeOps(doc, body, add(body.center, shift)),
    said: `Alineé ${name} con ${other}: se corrió ${human(Math.hypot(shift.x, shift.y))} ${wayWords(frame, shift)}.`,
  };
}

const wayWords = (frame: Frame, v: Point): string =>
  directionWords(frame, nearestDirection(frame, v));

function guideDir(doc: Doc, body: Body, withId: string): Point | undefined {
  const [touch] = touchedWalls(doc, body.outline, body.center);
  if (touch) return touch.face.dir;
  const to = body.attach?.to;
  const host = to?.kind === "wall" ? own(doc.walls, to.wall_id) : undefined;
  const vano = own(doc.openings, withId);
  const wall = host ?? (vano ? wallOf(doc, vano) : undefined);
  return wall && unit(sub(wall.b, wall.a));
}

function alignWall(doc: Doc, wall: Wall, goal: Point, other: Wall | undefined): Draft {
  const dir = unit(sub(wall.b, wall.a));
  if (other && Math.abs(cross(dir, unit(sub(other.b, other.a)))) > 1e-3) {
    stop("Esos dos muros no van en la misma dirección: no se pueden alinear.");
  }
  const normal = leftNormal(dir);
  const mm = clean(dot(sub(goal, wall.a), normal));
  const ops = Math.abs(mm) < 1e-6 ? [] : moveWallOps(doc, wall.id, scale(normal, mm)).ops;
  return { ops, said: `Alineé el muro: se corrió ${human(mm)}.` };
}

// ---------- Girar ----------

/** Gira en su lugar. Si tocaba un muro (o dos), se corre lo justo para seguir tocándolo. */
export function rotate({ doc }: Ask, command: CommandOf<"rotate">): Draft {
  const { id, by_deg } = command;
  const name = nameOf(doc, id);
  const service = own(servicesOf(doc), id);
  if (service) return turnService({ doc }, id, by_deg, service);
  const body = bodyOf(doc, id);
  if (body === undefined) stop(`No se puede girar ${name}.`);
  if (by_deg % 360 === 0) stop("Dígame cuánto hay que girar.");
  const outline = relativeOutline(body, by_deg);
  const seats = touchedWalls(doc, body.outline, body.center).map(({ face }) => {
    const turned = outline.map((p) => add(p, body.center));
    return { normal: face.normal, slack: clearance(face, body.outline) - clearance(face, turned) };
  });
  const [first, ...rest] = seats;
  const second = first && rest.find((seat) => Math.abs(cross(first.normal, seat.normal)) > 0.1);
  const shift: Point = !first
    ? { x: 0, y: 0 }
    : ((second && solveFaces(first.normal, second.normal, first.slack, second.slack)) ??
      scale(first.normal, first.slack));
  const turn = `${String(Math.abs(by_deg)).replace(".", ",")}°`;
  return {
    ops: placeOps(doc, body, add(body.center, shift), by_deg),
    said: `Giré ${name} ${turn} ${by_deg > 0 ? "en el sentido del reloj" : "contra el sentido del reloj"}.`,
  };
}

// ---------- Repartir ----------

interface Item {
  id: string;
  /** Inicio y largo a lo largo de la línea en que se reparte. */
  start: number;
  size: number;
}

/**
 * Reparte con la misma separación libre. Con un muro, entre sus dos esquinas (también queda la
 * separación en las puntas); sin muro, la primera y la última pieza no se mueven.
 */
export function distribute({ doc }: Ask, command: CommandOf<"distribute">): Draft {
  const ids = [...new Set(command.ids)];
  if (ids.length < 2) stop("Para repartir necesito al menos dos piezas.");
  const along = command.along === undefined ? undefined : own(doc.walls, command.along);
  if (command.along !== undefined && along === undefined) stop("Ese muro ya no está en el plano.");
  if (along === undefined && ids.length < 3) {
    stop("Con dos piezas no hay qué repartir entre ellas. Dígame a lo largo de qué muro.");
  }
  const openings = ids.map((id) => own(doc.openings, id));
  if (openings.every((item) => item !== undefined)) {
    return distributeOpenings(doc, openings as Opening[], along);
  }
  const bodies = ids.map(
    (id) => bodyOf(doc, id) ?? stop("Solo puedo repartir piezas o vanos, no ambos."),
  );
  const first = bodies[0] as Body;
  const side = along && sideOfWall(doc, along.id, first.center);
  const dir = side ? side.face.dir : spreadDir(bodies);
  for (const body of side ? bodies : []) {
    // Correr de lado algo que está contra otro muro lo despegaría de él.
    const touched = touchedWalls(doc, body.outline, body.center);
    const parallel = touched.some(({ face }) => Math.abs(cross(face.dir, dir)) < 0.1);
    if (touched.length > 0 && !parallel)
      stop(`${capital(nameOf(doc, body.id))} está contra otro muro.`);
  }
  const origin = side ? side.a : { x: 0, y: 0 };
  const items = bodies.map((body): Item => {
    const outline = relativeOutline(body);
    const back = reach(outline, dir);
    return {
      id: body.id,
      start: dot(sub(body.center, origin), dir) - back,
      size: back + reach(outline, scale(dir, -1)),
    };
  });
  const { moves, gap } = spread(items, side ? [0, side.length] : undefined);
  const ops = [...moves].flatMap(([id, start]) => {
    const body = bodies.find((item) => item.id === id) as Body;
    const from = items.find((item) => item.id === id) as Item;
    return placeOps(doc, body, add(body.center, scale(dir, start - from.start)));
  });
  return { ops, said: saidSpread(items.length, gap) };
}

const saidSpread = (count: number, gap: number): string =>
  gap < 1
    ? `Repartí ${count} piezas, una al lado de la otra y sin separación.`
    : `Repartí ${count} piezas con ${human(gap)} libres entre una y otra.`;

/** Eje propio de la primera pieza en que las piezas están más separadas. */
function spreadDir(bodies: readonly Body[]): Point {
  const spanOf = (dir: Point): number => {
    const values = bodies.map((body) => dot(body.center, dir));
    return Math.max(...values) - Math.min(...values);
  };
  const [p, q] = axesOf((bodies[0] as Body).rotation);
  return spanOf(q) > spanOf(p) ? q : p;
}

function spread(
  items: readonly Item[],
  bounds: readonly [number, number] | undefined,
): { moves: Map<string, number>; gap: number } {
  const order = [...items].sort((x, y) => x.start + x.size / 2 - (y.start + y.size / 2));
  const last = order[order.length - 1] as Item;
  const [lo, hi] = bounds ?? [(order[0] as Item).start, last.start + last.size];
  const free = hi - lo - items.reduce((sum, item) => sum + item.size, 0);
  const gap = free / (bounds ? items.length + 1 : items.length - 1);
  if (gap < -1e-6) stop(`No caben: faltan ${human(free)}.`);
  const moves = new Map<string, number>();
  let at = bounds ? lo + gap : lo;
  order.forEach((item, i) => {
    const ends = i === 0 || i === order.length - 1;
    // Sin muro, las puntas no se tocan ni por redondeo.
    moves.set(item.id, !bounds && ends ? item.start : clean(at));
    at += item.size + gap;
  });
  return { moves, gap: Math.max(0, gap) };
}

function distributeOpenings(doc: Doc, openings: Opening[], along: Wall | undefined): Draft {
  const wall = wallOf(doc, openings[0] as Opening);
  if (openings.some((opening) => opening.wall_id !== wall.id) || (along && along.id !== wall.id)) {
    stop("Para repartir vanos tienen que estar todos en el mismo muro.");
  }
  const items = openings.map(({ id, offset, width }) => ({ id, start: offset, size: width }));
  const middle = items.reduce((sum, item) => sum + item.start + item.size / 2, 0) / items.length;
  const { moves, gap } = spread(items, along && freeSpan(doc, wall, middle));
  // Los que van hacia el final parten por el último, y los que vuelven, por el primero: así ninguno
  // pasa por encima de otro.
  const steps = [...moves].map(([id, to]) => ({
    opening: openings.find((item) => item.id === id) as Opening,
    to,
  }));
  const ahead = steps.filter(({ opening, to }) => to > opening.offset + 1e-6).reverse();
  const behind = steps.filter(({ opening, to }) => to < opening.offset - 1e-6);
  const ops: Op[] = [...ahead, ...behind].map(({ opening, to }) => openingMove(opening, to));
  return { ops, said: saidSpread(items.length, gap) };
}
