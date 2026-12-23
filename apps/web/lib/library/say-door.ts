import type { Op, Opening } from "@arquiagent/ops-schema";
import type { Command, CommandOption, PlanDoc } from "@arquiagent/plan-contract";
import { freeSpan, hingeEnd, resolveCommand } from "@arquiagent/plan-core";

import { runCommands } from "../plans/run-command.ts";
import { type Piece, piecesOf, type Point } from "../understand/pieces.ts";
import { tellsPast, wonders } from "../understand/phrase.ts";
import { wallOn } from "../understand/which.ts";
import type { Said } from "./add.ts";
import { plain } from "./kinds.ts";
import { readSize } from "./measures.ts";
import { doorName } from "../plans/door-name.ts";
import { ASKS, inRoom, placeOf, type SayInput, split } from "./say.ts";
import { middleOf } from "./spots.ts";

/**
 * "Pon una puerta corredera de 90 en el muro de la derecha" y "que la puerta sea de vaivén", sin IA.
 * Solo contesta si entiende la frase entera.
 */

type Leaf = NonNullable<Opening["leaf"]>;
type Wall = PlanDoc["walls"][string];

/** Ancho con que parte una puerta cuando no lo dice. Es una suposición, y queda anotada así. */
const USUAL_WIDTH_MM = 900;
const USUAL_DOUBLE_MM = 1400;
const MIN_WIDTH_MM = 300;
const MAX_OPTIONS = 4;

const COLD =
  "(?:camara(?: de (?:frio|congelad[oa]s?|refrigeracion)| frigorifica| fria)?|frigorific[ao])";
const LEAVES: ReadonlyArray<readonly [Leaf | null, string]> = [
  ["strip", "cortinas? (?:de )?(?:lamas|tiras|pvc|plastico|plastica)(?: de (?:pvc|plastico))?"],
  ["strip", "puertas? (?:de )?(?:lamas|tiras)(?: de (?:pvc|plastico))?"],
  ["cold_room", `puertas? (?:de |para )?(?:la )?${COLD}`],
  ["sliding", "puertas? (?:de )?(?:correderas?|corredizas?|deslizantes?)"],
  ["swing", "puertas? (?:de |tipo )?(?:vaiven|doble accion)"],
  ["hinged", "puertas? (?:batientes?|abatibles?|normal(?:es)?|comun(?:es)?|corrientes?)"],
  // "Una puerta" a secas: la corriente.
  [null, "puertas?"],
];
/** Lo mismo cuando ya se sabe que se habla de una puerta: "que sea corredera". */
const STYLES: ReadonlyArray<readonly [Leaf, string]> = [
  ["strip", "(?:una )?cortina (?:de )?(?:lamas|tiras|pvc|plastico|plastica)|(?:de )?lamas"],
  ["cold_room", `(?:una )?(?:puerta )?(?:de |para )${COLD}|frigorifica`],
  ["sliding", "(?:una )?(?:puerta )?(?:de )?(?:corredera|corrediza|deslizante)"],
  ["swing", "(?:una )?(?:puerta )?(?:de |tipo )?(?:vaiven|doble accion)"],
  ["hinged", "(?:una )?(?:puerta )?(?:batiente|abatible|normal|comun|corriente)"],
];
const LEAVES_SAID = /\s+(?:de\s+)?(?:(?:2|dos|doble)\s+hojas?|doble(?!\s+acci))\b/i;

const CHANGE =
  /^(?:por favor )?(?:quiero que|que|haz que|haz|cambia|cambie|cambiar|cambiala|cambiarla|deja|deje|dejala|hazla|convierte|conviertela|pon)(?: (?:que )?((?:la|esta|esa) (?:puerta|cortina)(?: de [a-z ]+?)?))?(?: (?:sea|quede|a|por|en|como))? (.+?)(?: por favor)?$/;
const SUBJECT_FIRST = /^((?:la|esta|esa) (?:puerta|cortina)) que sea (.+)$/;

/** ¿Puede hablar de una puerta? Es barato: evita leer la frase entera cada vez. */
export const speaksOfDoor = (said: string): boolean =>
  /\b(?:puertas?|cortinas?|correder[ao]s?|corrediz[ao]s?|vaiven|lamas|batientes?)\b/.test(
    plain(said),
  );

export function sayDoor(input: SayInput): Said | null {
  if (!speaksOfDoor(input.said) || tellsPast(input.said) || wonders(input.said)) return null;
  return addDoor(input) ?? changeDoor(input);
}

function addDoor(input: SayInput): Said | null {
  // "Dos hojas" no es una medida: se saca antes de buscar los números.
  const heard = input.said.replace(LEAVES_SAID, "");
  const double = heard !== input.said;
  const size = readSize(heard);
  const spoken = inRoom(size?.text ?? plain(heard), input);
  if (spoken === null) return null;
  const asked = ASKS.exec(spoken.text)?.[1];
  if (asked === undefined) return null;
  const { what, where } = split(asked);
  const known = LEAVES.find(([, words]) => new RegExp(`^${words}$`).test(what));
  if (!known || (size?.counts.length ?? 0) > 0 || size?.dims.d !== undefined) return null;
  const place = placeOf(input, where);
  if (!place || place.kind === "beside" || place.kind === "over" || place.kind === "middle") {
    return null;
  }

  const [style] = known;
  const wish: Wish = {
    leaf: style === "hinged" ? null : style,
    double,
    width: size?.dims.w,
    head: size?.dims.h,
  };
  const scene = { ...input, space: spoken.space ?? input.space };
  const said = doorName(style ?? undefined);
  const { doc, hit } = input;
  if (place.kind === "wall" || (place.kind === "here" && hit)) {
    const touched = hit && doc.openings[hit.entity_id]?.wall_id;
    const id = place.kind === "wall" ? place.wall_id : (touched ?? hit?.entity_id ?? "");
    const wall = doc.walls[id];
    if (!wall) return null;
    const command = doorIn(scene, wall, wish, place.kind === "here" ? hit?.point : undefined);
    return command ? { kind: "commands", commands: [command] } : noRoom(said);
  }
  if (place.kind === "side") {
    const wall = wallAt(scene, place.side);
    if (!wall) return null;
    const command = doorIn(scene, wall, wish);
    return command ? { kind: "commands", commands: [command] } : noRoom(said);
  }
  const options = SIDES.flatMap(([side, label]): CommandOption[] => {
    const wall = wallAt(scene, side);
    const command = wall && doorIn(scene, wall, wish);
    return command ? [{ label: `En el muro ${label}`, command }] : [];
  });
  return options.length > 0
    ? { kind: "question", text: `¿En qué muro pongo la ${said}?`, options }
    : noRoom(said);
}

const SIDES = [
  ["up", "de arriba"],
  ["down", "de abajo"],
  ["left", "de la izquierda"],
  ["right", "de la derecha"],
] as const;

const noRoom = (name: string): Said => ({
  kind: "cannot",
  message: `No hay espacio en ese muro para una ${name}.`,
});

function wallAt(scene: SayInput, side: (typeof SIDES)[number][0]): Wall | undefined {
  const at = middleOf(scene);
  if (!at) return undefined;
  const walls = piecesOf(scene.doc).filter((piece) => piece.type === "wall");
  const from: Piece = { id: "", type: "note", name: "", at };
  const found = wallOn(side, from, walls, scene.doc, scene.view);
  return found ? scene.doc.walls[found.id] : undefined;
}

interface Wish {
  /** null: batiente, que es la normal y no se anota. */
  leaf: Leaf | null;
  double: boolean;
  width: number | undefined;
  head: number | undefined;
}

/** Un vano que quepa en ese muro, lo más cerca que se pueda de `near` o de su centro. */
function doorIn(scene: SayInput, wall: Wall, wish: Wish, near?: Point): Command | null {
  const { doc } = scene;
  if (wall.kind === "demolish") return null;
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const u = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
  const along = (p: Point): number => (p.x - wall.a.x) * u.x + (p.y - wall.a.y) * u.y;
  const middle = middleOf(scene);
  const [lo, hi] = freeSpan(doc, wall, near ? along(near) : length / 2);
  const width = wish.width ?? (wish.double ? USUAL_DOUBLE_MM : USUAL_WIDTH_MM);
  if (width < MIN_WIDTH_MM) return null;
  const wanted = (near ? along(near) : (lo + hi) / 2) - width / 2;
  const taken = Object.values(doc.openings).filter((other) => other.wall_id === wall.id);
  // Los huecos que quedan entre los otros vanos.
  const starts = [lo, ...taken.map((other) => Math.max(lo, other.offset + other.width))];
  const offset = starts
    .flatMap((from) => {
      const next = Math.min(
        hi,
        ...taken.map((other) => other.offset).filter((at) => at >= from - 1),
      );
      return next - from >= width ? [Math.min(Math.max(wanted, from), next - width)] : [];
    })
    .filter((at) =>
      taken.every(
        (other) => at + width <= other.offset + 1 || at >= other.offset + other.width - 1,
      ),
    )
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
  if (offset === undefined) return null;

  // Abre hacia adentro, con la bisagra en la punta que queda más cerca de la esquina.
  const inward =
    middle && -u.y * (middle.x - wall.a.x) + u.x * (middle.y - wall.a.y) < 0 ? "right" : "left";
  const early = offset - lo <= hi - (offset + width);
  // Una corredera necesita el lado largo: corre hacia allá.
  const hinge = (wish.leaf === "sliding" ? !early : early) ? "start" : "end";
  const id = `o-${scene.newId().replace(/^e-/, "")}`;
  const ops: Op[] = [
    {
      op: "opening.add",
      id,
      wall_id: wall.id,
      offset: Math.round(offset),
      width,
      type: "door",
      ...(wish.leaf === "strip" ? {} : { swing: wish.double ? "double" : inward }),
      ...(wish.leaf === "strip" || wish.double ? {} : { hinge }),
      ...(wish.leaf ? { leaf: wish.leaf } : {}),
      ...(wish.head === undefined ? {} : { head: wish.head }),
    },
  ];
  const said = { source: "voice", sure: "read" } as const;
  const guessed = { source: "default", sure: "assumed" } as const;
  ops.push({ op: "fact.set", key: `${id}.width`, fact: wish.width === undefined ? guessed : said });
  if (wish.head !== undefined) ops.push({ op: "fact.set", key: `${id}.head`, fact: said });
  const command: Command = { verb: "raw", ops };
  return runCommands(doc, [command], scene.view, resolveCommand).kind === "ops" ? command : null;
}

/** "Que la puerta sea corredera": la elegida, la única, o se pregunta cuál. */
function changeDoor(input: SayInput): Said | null {
  const text = plain(input.said);
  const [subject, wanted] = (SUBJECT_FIRST.exec(text) ?? CHANGE.exec(text))?.slice(1) ?? [];
  if (wanted === undefined) return null;
  const style = STYLES.find(([, words]) => new RegExp(`^(?:${words})$`).test(wanted))?.[0];
  if (!style) return null;
  const doors = Object.values(input.doc.openings).filter((opening) => opening.type === "door");
  const touched = doors.filter((door) => door.id === input.hit?.entity_id);
  const picked = doors.filter((door) => input.selected.includes(door.id));
  const chosen = picked.length > 0 ? picked : touched;
  // Con otra cosa elegida y sin nombrar una puerta, no se sabe si habla de una puerta.
  if (subject === undefined && chosen.length === 0) return null;
  if (subject !== undefined && / de /.test(subject)) return null;
  // "La cortina" es la de lamas, y no cualquier puerta.
  const curtain = subject !== undefined && /cortina/.test(subject);
  const called = doors.filter((door) => (door.leaf === "strip") === curtain);
  const targets = chosen.length > 0 ? chosen : called.length > 0 || curtain ? called : doors;
  const [only, ...others] = targets;
  if (!only) return null;
  if (others.length === 0) {
    if ((only.leaf ?? "hinged") === style) {
      return { kind: "cannot", message: `Esa ya es una ${doorName(style)}.` };
    }
    return { kind: "commands", commands: [toLeaf(input.doc, only, style)] };
  }
  if (targets.length > MAX_OPTIONS) return null;
  return {
    kind: "question",
    text: "¿Cuál puerta?",
    options: inOrder(input, targets).map(({ door, place }) => ({
      label: `La ${doorName(door.leaf)} de ${(door.width / 1000).toFixed(2).replace(".", ",")} m, ${place}`,
      command: toLeaf(input.doc, door, style),
    })),
  };
}

function toLeaf(doc: PlanDoc, door: Opening, leaf: Leaf): Command {
  const hinge = leaf === "sliding" ? runsTo(doc, door) : undefined;
  const patch = { leaf: leaf === "hinged" ? null : leaf, ...(hinge ? { hinge } : {}) };
  return { verb: "raw", ops: [{ op: "opening.set", id: door.id, patch }] };
}

/** Hacia dónde corre, si para donde iba no le queda muro. */
function runsTo(doc: PlanDoc, door: Opening): "start" | "end" | undefined {
  const wall = doc.walls[door.wall_id];
  if (!wall || door.swing === "double") return undefined;
  const [lo, hi] = freeSpan(doc, wall, door.offset + door.width / 2);
  const room = { start: door.offset - lo, end: hi - (door.offset + door.width) };
  const now = hingeEnd(door);
  const other = now === "start" ? "end" : "start";
  return room[now] < door.width && room[other] > room[now] ? other : undefined;
}

/** Cada puerta con su lugar. Dos en el mismo muro se cuentan desde la izquierda o desde arriba. */
function inOrder(
  scene: SayInput,
  doors: readonly Opening[],
): Array<{ door: Opening; place: string }> {
  const at = new Map(piecesOf(scene.doc).map((piece) => [piece.id, piece.at]));
  return doors.map((door) => {
    const side = SIDES.find(([name]) => wallAt(scene, name)?.id === door.wall_id);
    const where = side ? `en el muro ${side[1]}` : "en otro muro";
    const same = doors.filter((other) =>
      side
        ? other.wall_id === door.wall_id
        : !SIDES.some(([n]) => wallAt(scene, n)?.id === other.wall_id),
    );
    if (same.length < 2) return { door, place: where };
    const flat = side?.[0] !== "left" && side?.[0] !== "right";
    const far = (other: Opening): number => at.get(other.id)?.[flat ? "x" : "y"] ?? 0;
    const rank = same.filter((other) => far(other) < far(door)).length + 1;
    return { door, place: `${where}, la ${rank}.ª desde ${flat ? "la izquierda" : "arriba"}` };
  });
}
