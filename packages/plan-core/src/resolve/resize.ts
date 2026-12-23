import {
  type Element,
  type Equipment,
  isLocked,
  type Op,
  type Opening,
  type Soffit,
  type Wall,
} from "@arquiagent/ops-schema";

import { apply } from "../apply.ts";
import {
  add,
  clean,
  cleanPt,
  cross,
  dist,
  dot,
  leftNormal,
  type Point,
  scale,
  sub,
  unit,
} from "../geometry.ts";
import { clearLengthsOf } from "../interior.ts";
import { capital, human, nameOf } from "../names.ts";
import { axesOf, type Body, bodyOf, own, placeOps } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { hostsAt, linksAt, moveWallOps, wallOps } from "./move-wall.ts";
import { openingRange, wallOf } from "./openings.ts";
import { setCeiling } from "./ceilings.ts";
import { resizeService, servicesOf } from "./services.ts";
import { askOwnCopy } from "./part.ts";
import { touchedWalls } from "./sides.ts";
import { ask, option, stop } from "./stop.ts";
import { directionWords, floorVector, nearestDirection, opposite } from "./view.ts";

type Resize = CommandOf<"resize">;

const WORDS: Record<Resize["dimension"], string> = {
  width: "de ancho",
  depth: "de fondo",
  height: "de alto",
  thickness: "de espesor",
  length: "de largo",
  drop: "de caída",
  sill: "de antepecho",
  head: "de altura hasta el dintel",
};

export function resize(context: Ask, command: Resize): Draft {
  const { doc } = context;
  const { id, dimension, mm } = command;
  const wall = own(doc.walls, id);
  if (wall) return resizeWall(context, command, wall);
  const opening = own(doc.openings, id);
  if (opening) return resizeOpening(context, command, opening);
  const ceiling = own(doc.ceilings, id);
  if (dimension === "height" && (ceiling || own(doc.spaces, id))) {
    const space_id = ceiling ? ceiling.space_id : id;
    if (space_id === undefined) {
      const shape = { kind: "flat", h: mm } as const;
      return {
        ops: [{ op: "ceiling.set", id, patch: { shape } }],
        said: `Dejé ese cielo a ${human(mm)}.`,
      };
    }
    return setCeiling(context, { verb: "set_ceiling", space_id, h: mm });
  }
  const service = own(servicesOf(doc), id);
  if (service) return resizeService(context, command, service) ?? noSuch(context, command);
  const body = bodyOf(doc, id);
  if (body === undefined) return noSuch(context, command);
  switch (body.kind) {
    case "equipment":
      return resizeEquipment(context, command, body, own(doc.equipment, id) as Equipment);
    case "soffit":
      return resizeSoffit(context, command, body, own(doc.soffits, id) as Soffit);
    case "element":
      return resizeElement(context, command, own(doc.elements, id) as Element);
  }
}

const noSuch = ({ doc }: Ask, { id, dimension }: Resize): never =>
  stop(`${capital(nameOf(doc, id))} no tiene medida ${WORDS[dimension]}.`);

const saidSize = ({ doc }: Ask, { id, dimension, mm }: Resize): string =>
  `${capital(nameOf(doc, id))} ahora mide ${human(mm)} ${WORDS[dimension]}`;

/**
 * Lado de un eje que se queda quieto: +1, −1 o 0 (el centro). El que se pidió; si no, el que toca un
 * muro.
 */
function stillSide(context: Ask, command: Resize, body: Body, axis: Point): number {
  if (command.keep !== undefined) {
    const along = dot(floorVector(context.frame, command.keep), axis);
    if (Math.abs(along) < 0.5) {
      stop("Ese lado no cambia con esa medida. Dígame cuál de los otros dos se queda quieto.");
    }
    return Math.sign(along);
  }
  const { doc } = context;
  const sides = touchedWalls(doc, body.outline, body.center).map((t) => -dot(t.face.normal, axis));
  const attach = body.attach?.to;
  const host = attach?.kind === "wall" ? own(doc.walls, attach.wall_id) : undefined;
  if (host) {
    // Apoyada con separación: también crece alejándose de su muro.
    const normal = leftNormal(unit(sub(host.b, host.a)));
    const out = dot(sub(body.center, host.a), normal) < 0 ? -1 : 1;
    sides.push(-dot(normal, axis) * out);
  }
  const touching = sides.filter((side) => Math.abs(side) > 0.9).map(Math.sign);
  return touching.includes(1) === touching.includes(-1) ? 0 : (touching[0] as number);
}

function resizeEquipment(context: Ask, command: Resize, body: Body, piece: Equipment): Draft {
  const { dimension, mm, id } = command;
  if (isLocked(piece)) askOwnCopy(context, piece, (next) => resize(next, command).ops);
  const said = `${saidSize(context, command)}.`;
  if (dimension === "height") {
    const top = command.keep === "up" && piece.base_z !== undefined && piece.height !== undefined;
    const base = top ? { base_z: clean((piece.base_z ?? 0) + (piece.height ?? 0) - mm) } : {};
    return { ops: [{ op: "equipment.set", id, patch: { height: mm, ...base } }], said };
  }
  const wide = dimension === "width" || dimension === "length";
  if (!wide && dimension !== "depth") noSuch(context, command);
  const axis = axesOf(body.rotation)[wide ? 0 : 1];
  const footprint = wide ? { ...piece.footprint, w: mm } : { ...piece.footprint, d: mm };
  const growth = mm - (wide ? piece.footprint.w : piece.footprint.d);
  const shift = scale(axis, (-stillSide(context, command, body, axis) * growth) / 2);
  const ops: Op[] = [
    { op: "equipment.set", id, patch: { footprint } },
    ...placeOps(context.doc, body, add(body.center, shift)),
  ];
  // Lo que cuelga de ella (una campana) se queda donde está: el muro sigue en el mismo lugar.
  for (const other of Object.values(context.doc.equipment)) {
    const to = other.attach?.to;
    if (ops.length > 1 && to?.kind === "equipment" && to.equipment_id === id) {
      ops.push({ op: "equipment.move", id: other.id, position: other.position });
    }
  }
  // Crecer y correrse no cambian la distancia al muro: se guarda la misma.
  if (piece.attach && piece.attach.to.kind !== "equipment") {
    ops.push({ op: "equipment.set", id, patch: { attach: attachAfter(context, ops, piece) } });
  }
  return { ops, said };
}

/** El apoyo con la distancia que de verdad queda; el lado pedido puede haberlo alejado. */
function attachAfter({ doc }: Ask, ops: Op[], piece: Equipment): NonNullable<Equipment["attach"]> {
  const attach = piece.attach as NonNullable<Equipment["attach"]>;
  // Se achica antes de correrse o al revés: si en el paso intermedio se soltó, se vuelve a apoyar.
  const result = apply(doc, ops);
  return (result.ok ? result.value.equipment[piece.id]?.attach : undefined) ?? attach;
}

function resizeSoffit(context: Ask, command: Resize, body: Body, soffit: Soffit): Draft {
  const { dimension, mm, id } = command;
  const said = `${saidSize(context, command)}.`;
  if (dimension === "drop" || dimension === "height") {
    return { ops: [{ op: "soffit.set", id, patch: { drop: mm } }], said };
  }
  const wide = dimension === "width" || dimension === "length";
  if (!wide && dimension !== "depth") noSuch(context, command);
  if (soffit.polygon.length === 3) {
    const polygon = scaledTriangle(soffit.polygon, wide, mm);
    return { ops: [{ op: "soffit.set", id, patch: { polygon } }], said };
  }
  const axis = axesOf(body.rotation)[wide ? 0 : 1];
  const along = soffit.polygon.map((p) => dot(p, axis));
  const [low, high] = [Math.min(...along), Math.max(...along)];
  const side = stillSide(context, command, body, axis);
  const fixed = side === 0 ? (low + high) / 2 : side > 0 ? high : low;
  const k = mm / (high - low) - 1;
  const polygon = soffit.polygon.map((p, i) =>
    cleanPt(add(p, scale(axis, ((along[i] as number) - fixed) * k))),
  );
  return { ops: [{ op: "soffit.set", id, patch: { polygon } }], said };
}

/**
 * Una cenefa que cruza una esquina crece pareja desde la esquina: así sigue tocando los dos muros. El
 * ancho es el canto largo; el fondo, desde ese canto hasta la esquina.
 */
function scaledTriangle(polygon: readonly Point[], wide: boolean, mm: number): Point[] {
  const sides = polygon.map((from, i) => {
    const to = polygon[(i + 1) % 3] as Point;
    return { from, to, apex: polygon[(i + 2) % 3] as Point, length: dist(from, to) };
  });
  const { from, to, apex, length } = sides.reduce((x, y) => (y.length > x.length ? y : x));
  const now = wide ? length : Math.abs(cross(sub(apex, from), unit(sub(to, from))));
  return polygon.map((p) => cleanPt(add(apex, scale(sub(p, apex), mm / now))));
}

function resizeElement(context: Ask, command: Resize, element: Element): Draft {
  const { dimension, mm, id } = command;
  const { section, path } = element;
  const said = `${saidSize(context, command)}.`;
  const patch = (fields: Extract<Op, { op: "element.set" }>["patch"]): Draft => ({
    ops: [{ op: "element.set", id, patch: fields }],
    said,
  });
  if (dimension === "height") {
    if (path.length === 1) return patch({ height: mm });
    if (section.kind === "rect") return patch({ section: { ...section, d: mm } });
  }
  if (dimension === "width" || dimension === "depth") {
    if (section.kind === "round") return patch({ section: { kind: "round", diameter: mm } });
    if (dimension === "width") return patch({ section: { ...section, w: mm } });
    if (path.length === 1) return patch({ section: { ...section, d: mm } });
  }
  const [from, to] = path;
  if (dimension === "length" && path.length === 2 && from && to && dist(from, to) > 1) {
    const dir = unit(sub(to, from));
    const keep = command.keep && dot(floorVector(context.frame, command.keep), dir);
    const next =
      keep !== undefined && keep > 0
        ? [{ ...from, ...cleanPt(sub(to, scale(dir, mm))) }, to]
        : [from, { ...to, ...cleanPt(add(from, scale(dir, mm))) }];
    return patch({ path: next });
  }
  return noSuch(context, command);
}

function resizeOpening(context: Ask, command: Resize, opening: Opening): Draft {
  const { doc, frame } = context;
  const { dimension, mm, id, keep } = command;
  const name = nameOf(doc, id);
  const said = `${saidSize(context, command)}.`;
  const set = (patch: Extract<Op, { op: "opening.set" }>["patch"]): Draft => ({
    ops: [{ op: "opening.set", id, patch }],
    said,
  });
  if (dimension === "sill") return set({ sill: mm });
  if (dimension === "head") return set({ head: mm });
  if (dimension === "height") {
    const sill = opening.sill ?? (opening.type === "window" ? undefined : 0);
    if (sill === undefined)
      stop("No sé a qué altura parte la ventana. Dígame primero su antepecho.");
    return set({ head: clean(sill + mm) });
  }
  if (dimension !== "width" && dimension !== "length") noSuch(context, command);
  const wall = wallOf(doc, opening);
  const dir = unit(sub(wall.b, wall.a));
  const along = keep === undefined ? 0 : dot(floorVector(frame, keep), dir);
  if (keep !== undefined && Math.abs(along) < 0.35) {
    stop(
      `${capital(name)} crece a lo largo del muro. Dígame cuál de esos dos lados se queda quieto.`,
    );
  }
  const growth = mm - opening.width;
  const [lo, last] = openingRange(doc, opening);
  const hi = last + opening.width;
  if (mm > hi - lo + 1e-6)
    stop(`${capital(name)} no puede medir ${human(mm)}: ahí caben ${human(hi - lo)}.`);
  const wanted = opening.offset - (along > 0 ? growth : along < 0 ? 0 : growth / 2);
  const offset = clean(Math.min(hi - mm, Math.max(lo, wanted)));
  const shifted = Math.abs(offset - wanted) > 1e-6;
  if (shifted && keep !== undefined) {
    stop(`${capital(name)} no cabe con ${human(mm)} si ese lado se queda quieto.`);
  }
  return {
    ops: [{ op: "opening.set", id, patch: { width: mm, offset } }],
    said: shifted ? `${said.slice(0, -1)}; se corrió un poco para caber.` : said,
  };
}

// ---------- Muros ----------

function resizeWall(context: Ask, command: Resize, wall: Wall): Draft {
  const { doc, frame } = context;
  const { dimension, mm, id, keep } = command;
  const said = saidSize(context, command);
  if (dimension === "height") {
    return { ops: [{ op: "wall.set", id, patch: { height: mm } }], said: `${said}.` };
  }
  if (dimension === "width" || dimension === "depth") {
    ask("¿Qué medida del muro quiere cambiar?", [
      option(`Dejarlo de ${human(mm)} de largo`, { ...command, dimension: "length" }),
      option(`Dejarlo de ${human(mm)} de espesor`, { ...command, dimension: "thickness" }),
    ]);
  }
  const dir = unit(sub(wall.b, wall.a));
  if (dimension === "thickness") {
    const thicker: Op = { op: "wall.set", id, patch: { thickness: mm } };
    if (keep === undefined) return { ops: [thicker], said: `${said}.` };
    // Para que una cara quede quieta, el eje se corre la mitad de lo que cambia.
    const normal = leftNormal(dir);
    const side = dot(floorVector(frame, keep), normal);
    if (Math.abs(side) < 0.35) stop("Dígame cuál de las dos caras del muro se queda quieta.");
    const shift = scale(normal, (-Math.sign(side) * (mm - wall.thickness)) / 2);
    return { ops: [...moveWallOps(doc, id, cleanPt(shift)).ops, thicker], said: `${said}.` };
  }
  if (dimension !== "length") noSuch(context, command);
  return resizeLength(context, command, wall, dir);
}

/**
 * Largo de un muro, como se mide en obra: unido por las dos puntas, el largo libre por dentro, y se
 * corre el muro del otro extremo (cuál, lo dice la persona); unido por una, desde la cara de ese muro
 * hasta la punta libre; suelto, de punta a punta. Si por dentro hay varios tramos, de eje a eje.
 */
function resizeLength(context: Ask, command: Resize, wall: Wall, dir: Point): Draft {
  const { doc, frame } = context;
  const { mm, keep, id } = command;
  const walls = Object.values(doc.walls);
  const self = new Set([id]);
  const joined = (["a", "b"] as const).map((end) => [
    ...linksAt(walls, wall[end], self).map((link) => link.wall),
    ...hostsAt(walls, wall[end], self),
  ]) as [Wall[], Wall[]];
  const count = joined.filter((list) => list.length > 0).length;
  const clear = [...new Set(clearLengthsOf(doc, id).map((value) => clean(value)))];
  const inside = count === 2 && clear.length === 1;
  const across = (other: Wall): boolean => Math.abs(dot(unit(sub(other.b, other.a)), dir)) < 0.35;
  const host = joined.flat().find(across);
  const axis = dist(wall.a, wall.b);
  const current =
    count === 2
      ? clear.length === 1
        ? (clear[0] as number)
        : axis
      : axis - (host?.thickness ?? 0) / 2;
  const growth = mm - current;
  const how =
    count === 2
      ? inside
        ? " por dentro"
        : ", de eje a eje"
      : host
        ? ", desde el muro al que se une"
        : "";
  const said = `El muro ahora mide ${human(mm)} de largo${how}`;

  if (keep === undefined && count === 2) {
    const forward = nearestDirection(frame, dir);
    ask(
      `Ese muro está unido por los dos lados. ¿Por dónde ${growth < 0 ? "lo acorto" : "lo alargo"}?`,
      [forward, opposite(forward)].map((side) =>
        option(`Por el extremo que queda ${directionWords(frame, side)}`, {
          ...command,
          keep: opposite(side),
        }),
      ),
    );
  }
  if (keep === undefined && count === 0) {
    const half = scale(dir, growth / 2);
    const to = { a: cleanPt(sub(wall.a, half)), b: cleanPt(add(wall.b, half)) };
    return { ops: wallOps(doc, wall, to), said: `${said}.` };
  }
  const along = keep === undefined ? 0 : dot(floorVector(frame, keep), dir);
  if (keep !== undefined && Math.abs(along) < 0.35) {
    stop("Dígame cuál de las dos puntas del muro se queda quieta.");
  }
  const end = keep === undefined ? (joined[0].length > 0 ? "b" : "a") : along > 0 ? "a" : "b";
  const shift = cleanPt(scale(dir, end === "b" ? growth : -growth));
  const others = joined[end === "a" ? 0 : 1];
  if (others.length === 0) {
    const to = { a: wall.a, b: wall.b, [end]: cleanPt(add(wall[end], shift)) };
    return { ops: wallOps(doc, wall, to), said: `${said}.` };
  }
  // En la punta puede llegar más de un muro: el que hay que correr es el que da la medida pedida.
  for (const other of others.filter(across)) {
    const { ops } = Math.abs(growth) < 1e-6 ? { ops: [] } : moveWallOps(doc, other.id, shift);
    if (inside && !measures(doc, ops, id, mm)) continue;
    return { ops, said: `${said}; se corrió ${human(growth)} el muro de ese extremo.` };
  }
  return stop("No puedo cambiar ese largo moviendo un solo muro. Dígame qué muro hay que correr.");
}

function measures(doc: Ask["doc"], ops: Op[], id: string, mm: number): boolean {
  const result = apply(doc, ops);
  // Si no se puede aplicar, que lo explique la revisión final.
  return !result.ok || clearLengthsOf(result.value, id).some((value) => Math.abs(value - mm) < 0.5);
}
