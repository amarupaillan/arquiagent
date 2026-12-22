import type { Attach, Equipment } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";

import { solveFaces } from "../attach.ts";
import type { Doc } from "../doc.ts";
import {
  add,
  centroid,
  clean,
  cleanPt,
  cross,
  dist,
  dot,
  EPS,
  normalDeg,
  type Point,
  pointSegmentDistance,
  scale,
  signedArea,
  sub,
  unit,
} from "../geometry.ts";
import { isOverhead } from "../labels.ts";
import { capital, human, nameOf, of } from "../names.ts";
import { axesOf, type Body, bodyOf, own, placeOps, reach, relativeOutline } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { innerPoint } from "./move-wall.ts";
import { cornerDirection, openingCenter, snapOpening } from "./openings.ts";
import {
  awayFrom,
  type Corner,
  cornerOfWalls,
  cornersIn,
  type Side,
  sideOfWall,
  wallNear,
} from "./sides.ts";
import { ask, option, stop } from "./stop.ts";
import { tryOps } from "./trial.ts";
import { cornerWords, wallWords } from "./view.ts";

type Snap = CommandOf<"snap_to">;
type CornerTarget = Extract<Snap["target"], { kind: "corner" }>;

export function snapTo(context: Ask, command: Snap): Draft {
  const { doc } = context;
  const { id, target } = command;
  if ((command.gap ?? 0) < 0) stop("La separación no puede ser negativa.");
  if (own(doc.walls, id))
    stop("Un muro no se puede pegar a otra cosa. Dígame cuánto hay que correrlo.");
  const opening = own(doc.openings, id);
  if (opening) return snapOpening(context, command, opening);
  const body = bodyOf(doc, id);
  if (body === undefined) stop(`No se puede mover ${nameOf(doc, id)}.`);
  if (target.kind === "point") return snapToPoint(context, command, body, target.at);
  if (target.kind === "piece" && !own(doc.walls, target.id)) {
    const vano = own(doc.openings, target.id);
    if (vano === undefined) return snapToPiece(context, command, body, target.id);
    // "El lavaplatos bajo la ventana": contra ese muro y centrado en el vano.
    const center = openingCenter(doc, vano);
    return snapToWall(context, command, body, vano.wall_id, center);
  }
  askHow(context, command, body);
  if (target.kind === "corner") return snapToCorner(context, command, body, target);
  const wallId = target.kind === "wall" ? target.wall_id : target.id;
  if (command.how === "diagonal") {
    const corner = { kind: "corner", wall_a: wallId } as const;
    return snapToCorner(context, command, body, corner);
  }
  return snapToWall(context, command, body, wallId);
}

/** Un ángulo que no es un cuarto de vuelta se puede entender de varias maneras: no se elige por la persona. */
function askHow({ doc }: Ask, command: Snap, body: Body): void {
  const { angle, how, target, id } = command;
  if (angle === undefined || how !== undefined || Math.abs(angle) % 90 === 0) return;
  const text = degrees(angle);
  const corner =
    target.kind === "wall" ? { kind: "corner" as const, wall_a: target.wall_id } : target;
  ask(`¿Cómo dejo ${nameOf(doc, id)} a ${text}?`, [
    option(`Girar la pieza ${text} y apoyarla ahí`, { ...command, how: "rotated" }),
    option("Cruzar la esquina en diagonal", { ...command, target: corner, how: "diagonal" }),
    ...(body.kind === "soffit"
      ? [
          option(`Solo cortar el canto a ${text}`, {
            verb: "set_edge",
            id,
            edge: "chamfer",
          } as Command),
        ]
      : []),
  ]);
}

// ---------- Orientación ----------

/** Giro que deja una pieza con su espalda plana contra una cara, sin contar el ángulo pedido. */
export function flatTurn(doc: Doc, body: Body, normal: Point, asked: number): number {
  if (body.kind === "equipment") {
    // Con rotación 0 el frente mira hacia +y: el frente queda hacia donde apunta la normal.
    const facing = (Math.atan2(-normal.x, normal.y) * 180) / Math.PI;
    return normalDeg(facing - body.rotation);
  }
  if (body.kind === "element") return 0;
  // Una cenefa que ya estaba en ángulo se endereza primero: si no, repetir la orden la seguiría girando.
  const tilt = tiltOf(body, asked);
  const outline = relativeOutline(body, -tilt);
  const turns = outline.map((from, i) => {
    const edge = sub(outline[(i + 1) % outline.length] as Point, from);
    const sign = Math.sign(signedArea(outline));
    const outward = { x: edge.y * sign, y: -edge.x * sign };
    const back = scale(normal, -1);
    return (Math.atan2(cross(outward, back), dot(outward, back)) * 180) / Math.PI;
  });
  const least = turns.reduce((best, turn) =>
    Math.abs(turn) < Math.abs(best) - 1e-6 ? turn : best,
  );
  return normalDeg(least - tilt);
}

/**
 * Giro con que la pieza quedó apoyada y que hay que descontar. Un cuarto de vuelta solo cuenta si la
 * orden nueva también trae un ángulo: "pégala al otro muro" no endereza lo que ya quedó derecho.
 */
function tiltOf(body: Body, asked: number): number {
  const angle = body.attach?.angle ?? 0;
  return Math.abs(angle) % 90 === 0 && asked === 0 ? 0 : angle;
}

export const attachOf = (to: Attach["to"], gap: number, angle: number): Attach => {
  const turn = normalDeg(angle);
  return { to, gap, ...(turn === 0 ? {} : { angle: turn }) };
};

/** Solo equipos y cenefas guardan en qué se apoyan; se omite si no cambia. */
export function newAttach(body: Body, attach: Attach): Attach | undefined {
  if (body.kind === "element") return undefined;
  return JSON.stringify(sorted(body.attach)) === JSON.stringify(sorted(attach))
    ? undefined
    : attach;
}
const sorted = (attach?: Attach): unknown =>
  attach && [attach.gap, attach.angle ?? 0, Object.entries(attach.to).sort()];

function angleFor(command: Snap, body: Body): number {
  const angle = command.angle ?? 0;
  // Un elemento no guarda en qué se apoya: el ángulo no tendría desde dónde medirse.
  if (angle !== 0 && body.kind === "element") {
    stop("Primero pídame girar esa pieza, y después apoyarla ahí.");
  }
  return angle;
}

const gapWords = (gap: number, what: string): string =>
  gap === 0 ? `tocando ${what}` : `a ${human(gap)} ${of(what)}`;

// ---------- Muro ----------

function snapToWall(
  { doc, frame }: Ask,
  command: Snap,
  body: Body,
  wallId: string,
  centered?: Point,
): Draft {
  const side = sideOfWall(doc, wallId, body.center);
  if (side === undefined) stop("Ese muro ya no está en el plano.");
  const gap = command.gap ?? 0;
  const angle = angleFor(command, body);
  const { normal, dir } = side.face;
  const deg = normalDeg(flatTurn(doc, body, normal, angle) + angle);
  const outline = relativeOutline(body, deg);
  const [low, high] = [reach(outline, dir), reach(outline, scale(dir, -1))];
  const name = nameOf(doc, body.id);
  if (low + high > side.length + EPS) {
    stop(
      `${capital(name)} mide ${human(low + high)} y ese muro tiene ${human(side.length)} libres.`,
    );
  }
  const wanted = dot(sub(centered ?? body.center, side.a), dir);
  const along = Math.min(side.length - high, Math.max(low, wanted));
  const center = cleanPt(
    add(add(side.a, scale(dir, along)), scale(normal, gap + reach(outline, normal))),
  );
  const host = side.wallIds.includes(wallId) && centered ? wallId : wallNear(doc, side, center);
  const attach = attachOf({ kind: "wall", wall_id: host }, gap, angle);
  const wall = wallWords(frame, normal);
  const turned = angle === 0 ? "" : `, girando ${degrees(angle)} respecto de él`;
  return {
    ops: placeOps(doc, body, center, deg, newAttach(body, attach)),
    said: `Dejé ${name} ${gapWords(gap, wall)}${turned}${centered ? ", al centro del vano" : ""}.`,
  };
}

const degrees = (deg: number): string =>
  `${Math.round(Math.abs(deg) * 10) / 10}°`.replace(".", ",");

// ---------- Esquina ----------

function snapToCorner(context: Ask, command: Snap, body: Body, target: CornerTarget): Draft {
  const { doc } = context;
  const corner = pickCorner(context, command, body, target);
  const place = cornerName(context, corner);
  if (command.how === "diagonal") return crossCorner(context, command, body, corner, place);
  const gap = command.gap ?? 0;
  const angle = angleFor(command, body);
  const [back, other] = backFirst(doc, body, corner, angle);
  const deg = normalDeg(flatTurn(doc, body, back.face.normal, angle) + angle);
  const outline = relativeOutline(body, deg);
  const offset = solveFaces(
    back.face.normal,
    other.face.normal,
    gap + reach(outline, back.face.normal),
    gap + reach(outline, other.face.normal),
  ) as Point;
  const center = cleanPt(add(corner.point, offset));
  const attach = attachOf(cornerRef(doc, corner, [back, other]), gap, angle);
  const turned = angle === 0 ? "" : `, girando ${degrees(angle)}`;
  return {
    ops: placeOps(doc, body, center, deg, newAttach(body, attach)),
    said: `Dejé ${nameOf(doc, body.id)} en ${place}, ${gapWords(gap, "los dos muros")}${turned}.`,
  };
}

const cornerRef = (doc: Doc, corner: Corner, sides: readonly [Side, Side]): Attach["to"] => ({
  kind: "corner",
  wall_a: wallNear(doc, sides[0], corner.point),
  wall_b: wallNear(doc, sides[1], corner.point),
});

/** El muro de la espalda: el que pide girar menos la pieza. Lo ya apoyado con un giro conserva el suyo. */
function backFirst(doc: Doc, body: Body, corner: Corner, asked: number): readonly [Side, Side] {
  const [p, q] = corner.sides;
  const to = body.attach?.to;
  if (to?.kind === "corner" && (body.attach?.angle ?? 0) !== 0) {
    const names = [p, q].map((side) => side.wallIds);
    if (names[0]?.includes(to.wall_a) && names[1]?.includes(to.wall_b)) return [p, q];
    if (names[1]?.includes(to.wall_a) && names[0]?.includes(to.wall_b)) return [q, p];
  }
  const turn = (side: Side): number => Math.abs(flatTurn(doc, body, side.face.normal, asked));
  return turn(q) < turn(p) - 1e-6 ? [q, p] : [p, q];
}

/**
 * Cruza la esquina en diagonal.
 * - Equipo: centrado en la bisectriz, de frente al recinto, con las dos esquinas de su espalda
 *   tocando los muros (o a `gap` de ellos).
 * - Cenefa: un triángulo con el mismo largo por cada muro y la misma área que tenía, redondeado al
 *   centímetro. Si no cabe, llega hasta donde termina el muro más corto.
 */
function crossCorner(
  { doc }: Ask,
  command: Snap,
  body: Body,
  corner: Corner,
  place: string,
): Draft {
  const gap = command.gap ?? 0;
  const [p, q] = corner.sides;
  const [alongP, alongQ] = [awayFrom(corner, p), awayFrom(corner, q)];
  const half = Math.acos(Math.min(1, Math.max(-1, dot(alongP, alongQ)))) / 2;
  const bisector = unit(add(alongP, alongQ));
  const apex = add(corner.point, scale(bisector, gap / Math.sin(half)));
  const tilt = (half * 180) / Math.PI;
  const name = nameOf(doc, body.id);
  if (body.kind === "element") stop(`No sé cómo cruzar la esquina con ${name}.`);
  // El giro guardado se mide desde el primer muro, con el mismo signo que una rotación.
  const turned = Math.atan2(cross(p.face.normal, bisector), dot(p.face.normal, bisector));
  const angle = clean((turned * 180) / Math.PI);
  const attach = newAttach(body, attachOf(cornerRef(doc, corner, [p, q]), gap, angle));

  if (body.kind === "equipment") {
    const { w, d } = (doc.equipment[body.id] as Equipment).footprint;
    const deg = normalDeg(flatTurn(doc, body, bisector, 0));
    const center = cleanPt(add(apex, scale(bisector, w / 2 / Math.tan(half) + d / 2)));
    return {
      ops: placeOps(doc, body, center, deg, attach),
      said: `Dejé ${name} cruzando ${place} en diagonal, a ${degrees(90 - tilt)}, ${gapWords(gap, "los dos muros")}.`,
    };
  }
  const area = Math.abs(signedArea(body.outline));
  const ideal = Math.round(Math.sqrt((2 * area) / Math.sin(2 * half)) / 10) * 10;
  const inset = gap / Math.tan(half);
  const room = Math.floor(Math.min(p.length, q.length) - inset);
  const leg = Math.min(Math.max(ideal, 10), room);
  if (leg < 10) stop(`En ${place} no cabe ${name} con esa separación.`);
  const triangle = [apex, add(apex, scale(alongP, leg)), add(apex, scale(alongQ, leg))].map(
    cleanPt,
  );
  const same =
    body.outline.length === 3 && triangle.every((v) => body.outline.some((o) => dist(v, o) < 1e-6));
  const patch = { ...(same ? {} : { polygon: triangle }), ...(attach ? { attach } : {}) };
  const cut = leg < ideal ? "; es lo que cabe, quedó más chica" : "";
  return {
    ops: Object.keys(patch).length === 0 ? [] : [{ op: "soffit.set", id: body.id, patch }],
    said: `Dejé ${name} cruzando ${place} en diagonal, con ${human(leg)} por cada muro${gap === 0 ? "" : ` y a ${human(gap)} de ellos`}${cut}.`,
  };
}

const cornerName = ({ frame }: Ask, corner: Corner): string => {
  const words = cornerWords(frame, sub(corner.point, middleOf(corner)));
  return `la esquina ${words}`;
};

const middleOf = (corner: Corner): Point =>
  corner.room
    ? innerPoint(corner.room.polygon)
    : centroid([
        corner.point,
        ...corner.sides.map((s) => (dist(s.a, corner.point) < 1 ? s.b : s.a)),
      ]);

/**
 * Qué esquina es: la de los muros nombrados, la que se nombró por su lugar en la pantalla, la que se
 * tocó en 3D o la más cercana. Si hay otra casi igual de cerca (hasta 20 % más lejos), se pregunta.
 */
function pickCorner(context: Ask, command: Snap, body: Body, target: CornerTarget): Corner {
  const { doc, frame } = context;
  const { wall_a, wall_b, where } = target;
  for (const id of [wall_a, wall_b]) {
    if (id !== undefined && !own(doc.walls, id)) stop("Ese muro ya no está en el plano.");
  }
  const named = (list: Corner[]): Corner[] =>
    list.filter((corner) => {
      const [p, q] = corner.sides.map((side) => side.wallIds) as [string[], string[]];
      const has = (ids: string[], id?: string): boolean => id === undefined || ids.includes(id);
      return (has(p, wall_a) && has(q, wall_b)) || (has(q, wall_a) && has(p, wall_b));
    });
  let corners = named(cornersIn(doc, body.center));
  if (corners.length === 0 && (wall_a !== undefined || wall_b !== undefined)) {
    // Quizás es una esquina de otro recinto, o de dos muros que no cierran ninguno.
    corners = named(cornersIn(doc));
    const open = wall_a !== undefined && wall_b !== undefined && cornerOfWalls(doc, wall_a, wall_b);
    if (corners.length === 0 && open) corners = [open];
  }
  if (corners.length === 0) {
    stop(
      wall_a !== undefined && wall_b !== undefined
        ? "Esos dos muros no forman una esquina donde quepa algo."
        : "No encontré una esquina: los muros no se juntan.",
    );
  }

  const gapTo = (p: Point): number =>
    Math.min(
      ...body.outline.map((from, i) =>
        pointSegmentDistance(p, from, body.outline[(i + 1) % body.outline.length] as Point),
      ),
    );
  let distance: (corner: Corner) => number = (corner) => gapTo(corner.point);
  if (where !== undefined) {
    const toward = cornerDirection(where, frame.right, frame.up);
    const points = corners.map((corner) => corner.point);
    const most = (v: Point): number => Math.max(...points.map((p) => dot(p, v)));
    const x = scale(frame.right, Math.sign(dot(toward, frame.right)));
    const y = scale(frame.up, Math.sign(dot(toward, frame.up)));
    distance = ({ point }) => Math.hypot(most(x) - dot(point, x), most(y) - dot(point, y));
  } else if (frame.hit && wall_a === undefined && wall_b === undefined) {
    const hit = frame.hit.point;
    distance = (corner) => dist(corner.point, hit);
  }
  const ranked = corners
    .map((corner) => ({ corner, d: distance(corner), c: dist(corner.point, body.center) }))
    .sort((x, y) => (Math.abs(x.d - y.d) > 1 ? x.d - y.d : x.c - y.c));
  const [first, second] = ranked;
  if (first === undefined) stop("No encontré una esquina.");
  const both = wall_a !== undefined && wall_b !== undefined;
  const close = (other: typeof first): boolean => other.d <= first.d * 1.2 + EPS;
  if (both || second === undefined || !close(second)) return first.corner;
  // Si ya está apoyada en una de ellas y no se indicó otra, es esa: repetir la orden no pregunta.
  const to = body.attach?.to;
  if (to?.kind === "corner" && where === undefined && frame.hit === undefined) {
    const current = ranked.find(({ corner }) => {
      const [p, q] = corner.sides.map((side) => side.wallIds) as [string[], string[]];
      return (
        (p.includes(to.wall_a) && q.includes(to.wall_b)) ||
        (q.includes(to.wall_a) && p.includes(to.wall_b))
      );
    });
    if (current && close(current)) return current.corner;
  }
  // Tocando las dos esquinas a la vez (una pieza del ancho del recinto) decide el centro.
  if (first.d < 1 && second.c > first.c * 1.2) return first.corner;
  const options = ranked.filter(close).slice(0, 4);
  return ask(
    `Hay ${options.length} esquinas a una distancia parecida. ¿En cuál dejo ${nameOf(doc, body.id)}?`,
    options.map(({ corner, c }) => {
      const words = cornerWords(frame, sub(corner.point, middleOf(corner)));
      const [p, q] = corner.sides;
      const walls = {
        wall_a: wallNear(doc, p, corner.point),
        wall_b: wallNear(doc, q, corner.point),
      };
      return option(`La ${words} (a ${human(c)})`, {
        ...command,
        target: { kind: "corner", ...walls },
      });
    }),
  );
}

// ---------- Punto y pieza ----------

function snapToPoint({ doc }: Ask, command: Snap, body: Body, at: Point): Draft {
  const angle = angleFor(command, body);
  const deg =
    command.angle === undefined
      ? 0
      : normalDeg(angle - (body.kind === "element" ? 0 : body.rotation));
  const moved = dist(at, body.center);
  return {
    ops: placeOps(doc, body, at, deg),
    said: `Dejé ${nameOf(doc, body.id)} en ese punto, a ${human(moved)} de donde estaba.`,
  };
}

function snapToPiece(context: Ask, command: Snap, body: Body, targetId: string): Draft {
  const { doc, frame } = context;
  if (targetId === body.id) stop("Una pieza no se puede pegar a sí misma.");
  const target = bodyOf(doc, targetId);
  if (target === undefined) stop("Eso ya no está en el plano.");
  const gap = command.gap ?? 0;
  const [name, host] = [nameOf(doc, body.id), nameOf(doc, targetId)];
  const attach =
    target.kind === "equipment"
      ? newAttach(
          body,
          attachOf({ kind: "equipment", equipment_id: targetId }, gap, angleFor(command, body)),
        )
      : undefined;

  const piece = own(doc.equipment, body.id);
  const base = own(doc.equipment, targetId);
  if (piece && base && isOverhead(piece.label) && !isOverhead(base.label)) {
    return hangOver(doc, body, target, piece, base, command);
  }

  // Al costado: con el mismo frente y las espaldas en línea.
  const [across, front] = axesOf(target.rotation);
  const angle = angleFor(command, body);
  if (angle !== 0 && target.kind !== "equipment") {
    stop("Primero pídame girar esa pieza, y después dejarla ahí.");
  }
  const deg =
    target.kind === "equipment" ? normalDeg(flatTurn(doc, body, front, angle) + angle) : 0;
  const outline = relativeOutline(body, deg);
  const hostOutline = relativeOutline(target);
  const depth = reach(outline, front) - reach(hostOutline, front);
  const spots = [1, -1].map((sign) => {
    const out = scale(across, sign);
    const away = reach(hostOutline, scale(out, -1)) + gap + reach(outline, out);
    return { out, center: cleanPt(add(add(target.center, scale(out, away)), scale(front, depth))) };
  });
  const [near, other] = spots.sort(
    (x, y) => dist(x.center, body.center) - dist(y.center, body.center),
  ) as [(typeof spots)[0], (typeof spots)[0]];
  const words = (out: Point): string =>
    cornerSide(dot(out, frame.right), dot(out, frame.up), frame.scene);
  const opsAt = (center: Point): Draft["ops"] => placeOps(doc, body, center, deg, attach);
  // Si en un solo lado cabe, es ese; si cabe en los dos y están igual de cerca, se pregunta.
  const fits = [near, other].map(({ center }) => tryOps(doc, opsAt(center)).ok);
  const chosen = !fits[0] && fits[1] ? other : near;
  if (
    fits[0] === fits[1] &&
    dist(other.center, body.center) <= 1.2 * dist(near.center, body.center) + EPS
  ) {
    ask(
      `¿A qué lado ${of(host)} dejo ${name}?`,
      [near, other].map(({ out, center }) =>
        option(capital(words(out)), { verb: "raw", ops: opsAt(center) }),
      ),
    );
  }
  const distance = gap === 0 ? "sin separación" : `a ${human(gap)}`;
  return {
    ops: opsAt(chosen.center),
    said: `Dejé ${name} ${words(chosen.out)} ${of(host)}, ${distance}.`,
  };
}

function cornerSide(right: number, up: number, scene: boolean): string {
  if (Math.abs(right) >= Math.abs(up)) return right > 0 ? "a la derecha" : "a la izquierda";
  if (scene) return up > 0 ? "al fondo" : "adelante";
  return up > 0 ? "arriba" : "abajo";
}

/** Una campana va centrada sobre su equipo, con las espaldas en línea. `gap` es la altura libre entre los dos. */
function hangOver(
  doc: Doc,
  body: Body,
  target: Body,
  piece: Equipment,
  base: Equipment,
  command: Snap,
): Draft {
  const back = axesOf(target.rotation)[1];
  const center = cleanPt(
    add(target.center, scale(back, (piece.footprint.d - base.footprint.d) / 2)),
  );
  const deg = normalDeg(target.rotation - body.rotation + angleFor(command, body));
  const attach = newAttach(
    body,
    attachOf({ kind: "equipment", equipment_id: target.id }, 0, command.angle ?? 0),
  );
  const ops = placeOps(doc, body, center, deg, attach);
  const [name, host] = [nameOf(doc, body.id), nameOf(doc, target.id)];
  if (command.gap === undefined) {
    return { ops, said: `Dejé ${name} sobre ${host}, al centro y con las espaldas en línea.` };
  }
  if (base.height === undefined) stop(`No sé cuánto mide de alto ${host}: dígamelo primero.`);
  const base_z = clean((base.base_z ?? 0) + base.height + command.gap);
  return {
    ops: [...ops, { op: "equipment.set", id: body.id, patch: { base_z } }],
    said: `Dejé ${name} sobre ${host}, con ${human(command.gap)} libres entre los dos.`,
  };
}
