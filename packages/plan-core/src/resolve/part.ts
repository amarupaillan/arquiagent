import { type Equipment, type EquipmentBuild, isLocked, type Op } from "@arquiagent/ops-schema";

import { apply } from "../apply.ts";
import { type Doc, sortedIds } from "../doc.ts";
import { type Point, pointSegmentDistance } from "../geometry.ts";
import { classifyEquipment, type EquipmentKind } from "../kinds.ts";
import { capital, nameOf, to } from "../names.ts";
import { bodyOf, own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { touchedWalls } from "./sides.ts";
import { snapTo } from "./snap.ts";
import { ask, option, stop } from "./stop.ts";

type SetPart = CommandOf<"set_part">;

/** Los que aguantan en voladizo, afirmados a un muro. */
const LIGHT: ReadonlySet<EquipmentKind> = new Set(["counter", "sink", "hand_sink"]);
/** Una cubierta con patas: lleva repisa abajo y puede llevar respaldo. */
const TABLES: ReadonlySet<EquipmentKind> = new Set(["counter", "sink"]);
/** Se dibujan sin patas: con ruedas, colgados, o apoyados enteros en el piso. */
const NO_LEGS: ReadonlySet<EquipmentKind> = new Set([
  "hood",
  "wall_shelf",
  "shelving",
  "display_case",
  "mixer",
  "salamander",
  "tray_trolley",
  "bin",
  "water_softener",
  "water_filter",
  "wire_wall_shelf",
  "wire_shelving",
]);

export function setPart(context: Ask, command: SetPart): Draft {
  const { doc } = context;
  const { id } = command;
  const piece = own(doc.equipment, id);
  const name = nameOf(doc, id);
  if (piece === undefined) {
    stop(`${capital(name)} no tiene patas, repisa ni respaldo que cambiar.`);
  }
  const kind = classifyEquipment(piece);
  if (isLocked(piece)) {
    const away = command.part === "legs" && !command.on && !leaning(doc, id);
    const hold = command.hold ?? (away ? ({ kind: "base" } as const) : undefined);
    const wanted = { ...command, ...(hold ? { hold } : {}) };
    askOwnCopy(context, piece, (next) => setPart(next, wanted).ops);
  }
  if (command.part === "legs") return setLegs(context, command, piece, kind, name);
  const { part, on } = command;
  if (!TABLES.has(kind)) {
    const what = part === "shelf" ? "repisa abajo" : "respaldo";
    stop(`Solo un mesón o un lavafondos llevan ${what}, no ${name}.`);
  }
  if (part === "splashback") {
    const said = on ? `Le puse respaldo ${to(name)}.` : `Le saqué el respaldo ${to(name)}.`;
    return write(piece, { splashback: on ? true : undefined }, said);
  }
  if (on && piece.build?.stand !== undefined) {
    stop(`${capital(name)} no tiene patas donde apoyar una repisa.`);
  }
  const said = on
    ? `Le puse una repisa abajo ${to(name)}.`
    : `Le saqué la repisa de abajo ${to(name)}.`;
  return write(piece, { shelf: on ? undefined : false }, said);
}

function setLegs(
  context: Ask,
  command: SetPart,
  piece: Equipment,
  kind: EquipmentKind,
  name: string,
): Draft {
  const { doc } = context;
  const { hold } = command;
  if (kind === "unknown") {
    stop(`No sé qué forma tiene ${name}, así que no puedo cambiarle las patas.`);
  }
  if (NO_LEGS.has(kind)) {
    stop(`${capital(name)} se dibuja sin patas que ${command.on ? "poner" : "sacar"}.`);
  }
  if (command.on) return write(piece, { stand: undefined }, `Le puse patas ${to(name)}.`);
  const off = `Le saqué las patas ${to(name)}`;
  if (hold?.kind === "base") {
    return write(piece, { stand: "base" }, `${off}: queda cerrado hasta el piso.`);
  }
  const heavy = `es muy ${name.startsWith("la ") ? "pesada" : "pesado"} para`;
  if (!LIGHT.has(kind)) {
    const it = name.startsWith("la ") ? "colgarla" : "colgarlo";
    if (hold) stop(`${capital(name)} ${heavy} ${it} de un muro.`);
    const said = `${off}: queda sobre un zócalo cerrado, porque ${heavy} ${it}.`;
    return write(piece, { stand: "base" }, said);
  }
  const said = `${off}: queda en voladizo, afirmado al muro.`;
  const wanted = hold?.wall_id;
  if (leaning(doc, piece.id, wanted)) return write(piece, { stand: "wall" }, said);
  if (hold === undefined) {
    if (piece.build?.stand === "base") return write(piece, {}, off);
    ask(
      `Sin patas, ${name} tiene que afirmarse en algo, y no está contra un muro. ¿Cómo lo dejo?`,
      [
        option("Llevarlo al muro más cercano, en voladizo", { ...command, hold: { kind: "wall" } }),
        option("Cerrado hasta el piso", { ...command, hold: { kind: "base" } }),
      ],
    );
  }
  const wall_id = wanted ?? nearestWall(doc, piece.position);
  if (wall_id === undefined) stop(`No hay un muro donde afirmar ${name}.`);
  const target = { kind: "wall", wall_id } as const;
  const snapped = snapTo(context, { verb: "snap_to", id: piece.id, target });
  const built = write(piece, { stand: "wall" }, said);
  return { ops: [...snapped.ops, ...built.ops], said };
}

/**
 * Un producto de marca no se modifica: ni forma, ni partes, ni medidas. Se ofrece cambiar una copia
 * propia, que ya no es ese producto y queda sin confirmar. `change` es lo que él había pedido.
 */
export function askOwnCopy(
  context: Ask,
  piece: Equipment,
  change: (context: Ask) => readonly Op[],
): never {
  const { doc } = context;
  const { id } = piece;
  const label = capital(piece.category ?? piece.label.trim().split(/\s+/)[0] ?? piece.label);
  const swap: Op[] = [
    { op: "equipment.set", id, patch: { label, catalog_id: null } },
    // Sus medidas eran las de la ficha de ese producto.
    ...["footprint", "height"]
      .map((field) => `${id}.${field}`)
      .filter((key) => own(doc.facts, key)?.source === "catalog")
      .map((key): Op => ({ op: "fact.set", key, fact: { source: "default", sure: "assumed" } })),
  ];
  const swapped = apply(doc, swap);
  if (!swapped.ok) stop(`No se puede cambiar ${nameOf(doc, id)}.`);
  const ops = change({ ...context, doc: swapped.value });
  ask(
    `«${piece.label}» es un producto de marca y no se modifica. ¿Hago una copia propia con ese cambio? Ya no sería el producto de la marca.`,
    [option("Hacer una copia propia editable", { verb: "raw", ops: [...swap, ...ops] })],
  );
}

/** Deja escrito solo lo que se aparta de lo normal: volver atrás no deja rastro. */
function write(
  piece: Equipment,
  change: Partial<Record<keyof EquipmentBuild, unknown>>,
  said: string,
): Draft {
  const next = Object.entries({ ...piece.build, ...change }).filter(([, v]) => v !== undefined);
  const build = next.length > 0 ? (Object.fromEntries(next) as EquipmentBuild) : null;
  return { ops: [{ op: "equipment.set", id: piece.id, patch: { build } }], said };
}

/** Si toca un muro (o ese muro). */
function leaning(doc: Doc, id: string, wallId?: string): boolean {
  const body = bodyOf(doc, id);
  if (body === undefined) return false;
  const touched = touchedWalls(doc, body.outline, body.center);
  return touched.some((touch) => wallId === undefined || touch.wallId === wallId);
}

function nearestWall(doc: Doc, at: Point): string | undefined {
  const far = (id: string): number => {
    const wall = own(doc.walls, id);
    return wall ? pointSegmentDistance(at, wall.a, wall.b) : Number.POSITIVE_INFINITY;
  };
  return sortedIds(doc.walls)
    .filter((id) => own(doc.walls, id)?.kind !== "demolish")
    .sort((a, b) => far(a) - far(b))[0];
}

/** Piezas en voladizo que estaban contra un muro y con este cambio dejaron de estarlo. */
export function leftHanging(before: Doc, after: Doc): string[] {
  return sortedIds(after.equipment).filter(
    (id) =>
      own(after.equipment, id)?.build?.stand === "wall" &&
      own(before.equipment, id) !== undefined &&
      leaning(before, id) &&
      !leaning(after, id),
  );
}
