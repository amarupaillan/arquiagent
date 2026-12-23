import type { Command, Direction, PlanDoc, Target, View } from "@arquiagent/plan-contract";
import { changeComponent, classifyEquipment, editWords } from "@arquiagent/plan-core";

import { interiorRooms, pointInPolygon, SERVICES } from "@arquiagent/plan-core";

import { onScreen, type Piece, piecesOf } from "./pieces.ts";
import { wallOn } from "./which.ts";

/**
 * Texto de una opción, armado desde la orden que lleva. Nunca lo escribe la IA: lo que se lee en el
 * botón es exactamente lo que va a pasar al tocarlo.
 */
export function labelOf(command: Command, doc: PlanDoc, view: View): string {
  const name = (id: string): string => describePiece(id, doc, view);
  switch (command.verb) {
    case "move_by":
      return `Correr ${name(command.id)} ${humanMm(command.mm)} ${TOWARD[command.direction]}`;
    case "move_to":
      return `Mover ${name(command.id)} al lugar donde se soltó`;
    case "snap_to": {
      const place: Name = (id) => facing(id, command.id, doc, view) ?? name(id);
      const where =
        command.gap === undefined || command.gap === 0
          ? against(command.target, place)
          : `a ${humanMm(command.gap)} ${of(target(command.target, place))}`;
      const angle = command.angle ? `, a ${number(command.angle)}°` : "";
      const how =
        command.how === "diagonal" ? ", en diagonal" : command.how === "rotated" ? ", girado" : "";
      return `Dejar ${name(command.id)} ${where}${angle}${how}`;
    }
    case "set_edge": {
      const size = command.mm === undefined ? "" : ` de ${humanMm(command.mm)}`;
      return `Dejar ${name(command.id)} con ${EDGE[command.edge]}${size}`;
    }
    case "align":
      return `Alinear ${name(command.id)} con ${name(command.with_id)}${AXIS[command.axis ?? "none"]}`;
    case "rotate": {
      const side = command.by_deg < 0 ? "a la izquierda" : "a la derecha";
      return `Girar ${name(command.id)} ${number(Math.abs(command.by_deg))}° ${side}`;
    }
    case "resize": {
      const keep = command.keep ? `, sin mover el lado ${SIDE[command.keep]}` : "";
      return `Dejar ${name(command.id)} de ${humanMm(command.mm)} de ${DIMENSION[command.dimension]}${keep}`;
    }
    case "distribute":
      return `Repartir ${command.ids.length} piezas a la misma distancia`;
    case "delete":
      return `Borrar ${name(command.id)}`;
    case "set_state":
      return `Marcar ${name(command.id)} ${STATE[command.state]}`;
    case "set_part": {
      const { part, on, hold } = command;
      const it = name(command.id);
      if (part === "legs" && !on && hold) {
        const how = hold.kind === "wall" ? "afirmado al muro" : "cerrado hasta el piso";
        return `Dejar ${it} sin patas, ${how}`;
      }
      return `${on ? "Ponerle" : "Sacarle"} ${on ? PART[part].some : PART[part].the} ${to(it)}`;
    }
    case "set_component":
      return `${capital(bare(name(command.id)))}: ${insideWords(command, doc)}`;
    case "replace":
      return `Cambiar ${name(command.id)} por ${short(command.label)}`;
    case "set_ceiling": {
      const space = command.space_id === undefined ? undefined : doc.spaces[command.space_id];
      const slope = command.to
        ? `, llegando a ${humanMm(command.to.h)} ${TOWARD[command.to.direction]}`
        : "";
      return `Dejar el cielo de ${space ? short(space.name) : "todo el plano"} a ${humanMm(command.h)}${slope}`;
    }
    case "add_wall": {
      const { at, run, length, from, thickness } = command;
      const space = at.kind === "point" || !at.space_id ? undefined : doc.spaces[at.space_id];
      const where =
        at.kind === "beside"
          ? ` a ${humanMm(at.gap)} ${of(wallFrom(at.wall_id, doc, view) ?? name(at.wall_id))}`
          : at.kind === "middle"
            ? ` al medio${space ? ` de ${short(space.name)}` : ""}`
            : " donde tocó";
      const ways = view.kind === "scene" ? SCENE_RUN : PLAN_RUN;
      const way = run && at.kind !== "beside" ? `, ${ways[run]}` : "";
      const size = length === undefined ? "" : `, de ${humanMm(length)} de largo`;
      const start = from === undefined ? "" : `, desde el lado ${SIDE[from]}`;
      const thick = thickness === undefined ? "" : `, de ${humanMm(thickness)} de espesor`;
      return `Agregar un muro${where}${way}${size}${start}${thick}`;
    }
    case "add_service": {
      const { service, equipment_id, wall_id, at, channel, label } = command;
      const thing = channel
        ? "una canaleta"
        : label
          ? label
          : service === "drain"
            ? "un desagüe"
            : `un punto de ${SERVICES[service].name}`;
      const whom = equipment_id === undefined ? "" : ` para ${name(equipment_id)}`;
      if (wall_id !== undefined) return `Poner ${thing} en ${name(wall_id)}${whom}`;
      return `Poner ${thing}${whom}${at ? " donde tocó" : ""}`;
    }
    case "link_service":
      return command.on
        ? `Conectar ${name(command.id)} ${to(name(command.equipment_id))}`
        : `Desconectar ${name(command.id)} ${of(name(command.equipment_id))}`;
    case "set_need": {
      const what = `${SERVICES[command.service].name}${command.value ? `, ${short(command.value)}` : ""}`;
      return `Anotar que ${name(command.id)} ${command.needed ? "" : "no "}necesita ${what}`;
    }
    case "set_floor":
      return floorLabel(command, doc, name);
    case "raw":
      return "Hacer varios cambios";
  }
}

function floorLabel(
  { at, to: change }: Extract<Command, { verb: "set_floor" }>,
  doc: PlanDoc,
  name: Name,
): string {
  const room = at.kind === "room" ? roomName(doc, at.at) : "";
  const where =
    at.kind === "level"
      ? name(at.id)
      : at.side === undefined
        ? `todo el piso${room}`
        : at.depth === undefined
          ? `la mitad ${SIDE[at.side]}${room}`
          : `una franja de ${humanMm(at.depth)} en el lado ${SIDE[at.side]}${room}`;
  const place = at.kind === "level" ? `en vez de ${where}` : `en ${where}`;
  if (change.kind === "fall") {
    const how = change.percent === undefined ? "" : ` de ${number(change.percent)} %`;
    return `Darle caída${how} hacia la canaleta a ${where}`.replace(/ a el /, " al ");
  }
  const rise = `${change.mm > 0 ? "sube" : "baja"} ${humanMm(Math.abs(change.mm))}`;
  switch (change.kind) {
    case "shift":
    case "flat":
      return change.mm === 0
        ? `Dejar parejo ${where}`
        : `${change.mm > 0 ? "Subir" : "Bajar"} ${humanMm(Math.abs(change.mm))} ${where}`;
    case "ramp":
      return `Poner una rampa que ${rise}, ${place}`;
    case "steps":
      return `Poner ${change.count === 1 ? "una grada" : change.count ? `${change.count} gradas` : "gradas"}: ${rise}, ${place}`;
  }
}

/** " de Cocina": el recinto donde cae el punto, si tiene nombre y hay más de uno. */
function roomName(doc: PlanDoc, at: { x: number; y: number }): string {
  const spaces = Object.values(doc.spaces);
  if (spaces.length < 2) return "";
  const room = interiorRooms(doc).find((item) => pointInPolygon(at, item.polygon));
  const space = room && spaces.find((item) => pointInPolygon(item.anchor, room.polygon));
  return space ? ` de ${short(space.name)}` : "";
}

const MAX_CHANGE = 160;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const bare = (name: string): string => name.replace(/^(?:el|la|los|las) /, "");

/** Lo que cambia por dentro, una cosa tras otra. */
function insideWords(command: Extract<Command, { verb: "set_component" }>, doc: PlanDoc): string {
  const { id, changes, material, size } = command;
  const piece = doc.equipment[id];
  const after = changeComponent(
    (piece ?? doc.openings[id] ?? doc.walls[id])?.component,
    changes,
    material,
  );
  const sizes = (["width", "depth", "height"] as const).flatMap((key) => {
    const mm = size?.[key];
    return mm === undefined ? [] : [`${humanMm(mm)} de ${DIMENSION[key]}`];
  });
  if (size?.base_z !== undefined) sizes.push(`a ${humanMm(size.base_z)} del piso`);
  const lines = [
    ...editWords(changes, material, after, piece && classifyEquipment(piece)),
    ...sizes,
    ...(command.missing?.length ? [`sin ${command.missing.join(", ")}`] : []),
  ].map((line) => line.charAt(0).toLowerCase() + line.slice(1));
  const text = lines.join("; ") || "cambiar sus detalles";
  return text.length > MAX_CHANGE ? `${text.slice(0, MAX_CHANGE).trimEnd()}…` : text;
}

export const TOWARD = {
  left: "a la izquierda",
  right: "a la derecha",
  up: "hacia arriba",
  down: "hacia abajo",
} as const;
const SIDE = {
  left: "de la izquierda",
  right: "de la derecha",
  up: "de arriba",
  down: "de abajo",
} as const;
const CORNER = {
  top_left: "de arriba a la izquierda",
  top_right: "de arriba a la derecha",
  bottom_left: "de abajo a la izquierda",
  bottom_right: "de abajo a la derecha",
} as const;
const EDGE = {
  square: "el canto recto",
  chamfer: "el canto cortado a 45°",
  round: "el canto redondeado",
} as const;
const AXIS = {
  none: "",
  center: ", al centro",
  x: ", en la misma línea vertical",
  y: ", en la misma línea horizontal",
} as const;
const STATE = { existing: "como existente", new: "como nuevo", demolish: "para botarlo" } as const;
const PART = {
  legs: { some: "patas", the: "las patas" },
  shelf: { some: "una repisa abajo", the: "la repisa" },
  splashback: { some: "respaldo", the: "el respaldo" },
} as const;
const DIMENSION = {
  width: "ancho",
  depth: "fondo",
  height: "alto",
  thickness: "espesor",
  length: "largo",
  drop: "alto hacia abajo",
  sill: "antepecho",
  head: "altura de dintel",
} as const;

const PLAN_RUN = { across: "horizontal", away: "vertical" } as const;
const SCENE_RUN = { across: "de lado a lado", away: "hacia el fondo" } as const;

type Name = (id: string) => string;

function target(to: Target, name: Name): string {
  if (to.kind === "wall") return name(to.wall_id);
  if (to.kind === "piece") return name(to.id);
  if (to.kind === "point") return "el lugar marcado";
  if (to.where) return `la esquina ${CORNER[to.where]}`;
  return to.wall_a && to.wall_b
    ? `la esquina de ${name(to.wall_a)} con ${name(to.wall_b)}`
    : "la esquina más cercana";
}

const against = (to: Target, name: Name): string =>
  to.kind === "corner" || to.kind === "point"
    ? `en ${target(to, name)}`
    : `contra ${target(to, name)}`;
export const of = (name: string): string =>
  name.startsWith("el ") ? `del ${name.slice(3)}` : `de ${name}`;

const to = (name: string): string => (name.startsWith("el ") ? `al ${name.slice(3)}` : `a ${name}`);

const number = (value: number): string => String(Math.round(value * 100) / 100).replace(".", ",");

/** "8 mm", "50 cm", "1,05 m". */
export function humanMm(mm: number): string {
  if (Math.abs(mm) < 10) return `${number(mm)} mm`;
  if (Math.abs(mm) < 1000) return `${number(mm / 10)} cm`;
  const [whole, decimals = ""] = String(Math.round(mm) / 1000).split(".");
  return `${whole},${decimals.padEnd(2, "0")} m`;
}

const MAX_NAME = 30;
const short = (name: string): string =>
  name.length > MAX_NAME ? `${name.slice(0, MAX_NAME).trimEnd()}…` : name;

/** Nombre con artículo; si hay otras que se llaman igual, con lo que la distingue de ellas. */
export function describePiece(id: string, doc: PlanDoc, view: View): string {
  const pieces = piecesOf(doc);
  const piece = pieces.find((item) => item.id === id);
  if (!piece) return "esa pieza";
  const named = withArticle(short(piece.name));
  const same = pieces.filter((item) => item.type === piece.type && item.name === piece.name);
  return same.length < 2 ? named : `${named} ${whichOf(piece, same, view, named.startsWith("la"))}`;
}

/** Un muro visto desde la pieza que va contra él: "el muro de la derecha". */
function facing(id: string, from: string, doc: PlanDoc, view: View): string | null {
  const pieces = piecesOf(doc);
  const piece = pieces.find((item) => item.id === from);
  const walls = pieces.filter((item) => item.type === "wall");
  if (!piece || !walls.some((item) => item.id === id)) return null;
  const side = (["left", "right", "up", "down"] as const).find(
    (item) => wallOn(item, piece, walls, doc, view)?.id === id,
  );
  return side ? `el muro ${SIDE[side]}` : null;
}

/** Un muro visto desde el centro del plano. */
function wallFrom(id: string, doc: PlanDoc, view: View): string | null {
  const walls = piecesOf(doc).filter((item) => item.type === "wall");
  if (walls.length === 0) return null;
  const mean = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
  const points = Object.values(doc.walls).flatMap((wall) => [wall.a, wall.b]);
  const at = { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) };
  const middle: Piece = { id: "", type: "note", name: "", at };
  const side = (["left", "right", "up", "down"] as const).find(
    (item) => wallOn(item, middle, walls, doc, view)?.id === id,
  );
  return side ? `el muro ${SIDE[side]}` : null;
}

function whichOf(piece: Piece, same: readonly Piece[], view: View, feminine: boolean): string {
  if (piece.state === "new" && same.filter((item) => item.state === "new").length === 1) {
    return feminine ? "nueva" : "nuevo";
  }
  if (piece.state === "demolish" && same.filter((item) => item.state === "demolish").length === 1) {
    return "que se va a botar";
  }
  const places = same.map((item) => ({ item, ...onScreen({ x: 0, y: 0 }, item.at, view) }));
  const mine = places.find(({ item }) => item === piece) ?? { x: 0, y: 0 };
  const others = places.filter(({ item }) => item !== piece);
  const furthest: Array<[Direction, (at: { x: number; y: number }) => boolean]> = [
    ["left", (at) => mine.x < at.x - 1],
    ["right", (at) => mine.x > at.x + 1],
    ["up", (at) => mine.y < at.y - 1],
    ["down", (at) => mine.y > at.y + 1],
  ];
  const side = furthest.find(([, beyond]) => others.every(beyond))?.[0];
  if (side) return SIDE[side];
  const order = places.sort((a, b) => a.x - b.x || a.y - b.y).findIndex((at) => at.item === piece);
  return `${order + 1}${feminine ? ".ª" : ".º"} desde la izquierda`;
}

/** El artículo se deduce de la primera palabra: el nombre lo escribe la persona. */
function withArticle(name: string): string {
  const bare = name.trim().replace(/^(el|la|los|las)\s+/i, "");
  const first = (bare.split(/\s+/)[0] ?? "").toLowerCase();
  if (/^(lava|porta|corta|para|guarda|saca)\w*s$/.test(first)) return `el ${bare}`;
  if (/as$|iones$/.test(first)) return `las ${bare}`;
  if (/os$|ores$/.test(first)) return `los ${bare}`;
  return /(a|ión|dad)$/.test(first) ? `la ${bare}` : `el ${bare}`;
}
