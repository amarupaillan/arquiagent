import type { Command, Direction, PlanDoc, View } from "@arquiagent/plan-contract";
import { LIMITS } from "@arquiagent/ops-schema";

import { asksWall } from "./new-wall.ts";
import { namesPart, partProblem } from "./parts.ts";
import {
  type Clause,
  describes,
  isVerb,
  joined,
  type Mention,
  pointsElsewhere,
  readPhrase,
  sideOf,
  wonders,
} from "./phrase.ts";
import { nameTokens, type Piece, piecesOf, screenSide } from "./pieces.ts";
import { type LengthUnit, plain, type Quantity, readingsMm, toMm } from "./quantities.ts";
import { type Dimension, type Range, typicalSize } from "./sizes.ts";
import { taughtUnit } from "./taught.ts";
import type { PieceType, Selected } from "./types.ts";
import { isOnSide, mayMeanHeight, narrow, wallOn } from "./which.ts";

/**
 * Comprueba las órdenes de la IA contra el plano y contra la frase: que las piezas existan, que el
 * verbo tenga sentido en esa pieza y que ni la pieza, ni el verbo, ni el lado, ni el número sean
 * inventados. Si lo único que falta es elegir entre varias cosas claras (cuál puerta, qué unidad),
 * `ask` trae la pregunta lista.
 */
export interface CheckInput {
  doc: PlanDoc;
  view: View;
  said: string;
  selected: readonly Selected[];
  /** Pieza tocada en 3D. */
  hitId?: string | undefined;
  /** Lo que él ya enseñó. Solo una lección de unidades cambia algo aquí. */
  lessons: readonly string[];
  /** Pregunta que está contestando: lo que no repite se busca ahí. */
  asked?: string | undefined;
  /** Unidad que enseñó, si ya se sabe. Sin esto sale de `lessons`. */
  taught?: LengthUnit | null | undefined;
}

export interface Judgement {
  /** Con palabras que la IA puede usar para corregir. Vacío: sirve. */
  problems: string[];
  ask: { text: string; commands: Command[] } | null;
}

interface Problem {
  text: string;
  ask?: { text: string; commands: Command[] };
}

const MOVABLE: readonly PieceType[] = [
  "wall",
  "opening",
  "equipment",
  "soffit",
  "element",
  "service",
];
const ALLOWED: Readonly<Record<Exclude<Command["verb"], "raw">, readonly PieceType[]>> = {
  move_by: MOVABLE,
  move_to: MOVABLE,
  snap_to: MOVABLE,
  set_edge: ["soffit"],
  align: MOVABLE,
  rotate: ["equipment", "element", "soffit", "service"],
  resize: MOVABLE,
  distribute: ["opening", "equipment", "element"],
  delete: [...MOVABLE, "ceiling", "space", "note", "level"],
  set_state: [...MOVABLE, "ceiling"],
  set_part: ["equipment"],
  set_component: ["equipment", "opening"],
  replace: ["equipment"],
  set_ceiling: ["space"],
  add_wall: [],
  add_service: [],
  link_service: ["service"],
  set_need: ["equipment"],
  set_floor: ["level"],
};

export const LIMIT: Partial<Record<PieceType, Partial<Record<Dimension, Range>>>> = {
  wall: {
    thickness: LIMITS.wallThicknessMm,
    height: LIMITS.wallHeightMm,
    length: { min: 1, max: 100_000 },
  },
  opening: {
    width: LIMITS.openingWidthMm,
    height: LIMITS.openingWidthMm,
    sill: LIMITS.openingSillHeadMm,
    head: LIMITS.openingSillHeadMm,
  },
  equipment: {
    width: LIMITS.equipmentSideMm,
    depth: LIMITS.equipmentSideMm,
    height: LIMITS.heightMm,
  },
  soffit: {
    drop: LIMITS.soffitDropMm,
    height: LIMITS.soffitDropMm,
    width: { min: 20, max: 50_000 },
    depth: { min: 20, max: 50_000 },
    length: { min: 20, max: 50_000 },
  },
  element: {
    width: LIMITS.sectionSideMm,
    depth: LIMITS.sectionSideMm,
    height: LIMITS.heightMm,
    length: { min: 1, max: 100_000 },
  },
  service: {
    width: LIMITS.channelWidthMm,
    height: LIMITS.serviceHeightMm,
    length: { min: 1, max: 100_000 },
  },
  level: {},
};
export const MAX_OPTIONS = 4;

/** Todo lo que respondió la IA a una frase. */
export function judge(commands: readonly Command[], input: CheckInput): Judgement {
  const context = contextOf(input);
  const { refused, clauses } = readPhrase(input.said, context.pieces);
  if (refused && clauses.length === 0) {
    return blocked("Él dijo que NO lo hiciera: no cambies nada.");
  }
  // Contestando una pregunta ("el maestro dijo que 90") ya se sabe que quiere el cambio.
  if (!input.asked && wonders(input.said)) {
    return blocked("Cuenta lo que dijo otro, reclama o lo está pensando: pregunta si lo quiere.");
  }
  if (commands.length === 1) {
    const about = clauses.map(objectKey).filter((key) => key !== "");
    if (new Set(about).size > 1) return blocked("Pidió cambiar varias piezas: falta una orden.");
    const problems = inspect(commands[0] as Command, joined(clauses), context);
    const ask = problems.length === 1 ? (problems[0]?.ask ?? null) : null;
    return { problems: problems.map((problem) => problem.text), ask };
  }
  // Cada orden tiene que salir entera de una misma parte de la frase.
  const problems = commands.flatMap((command) => {
    const tries = clauses.map((clause) => inspect(command, clause, context));
    return tries.sort((a, b) => a.length - b.length)[0] ?? [{ text: "Él no pidió eso." }];
  });
  return { problems: [...new Set(problems.map((problem) => problem.text))], ask: null };
}

/**
 * Una opción de una pregunta propone lo que falta, así que un dato que él no dio no es un problema.
 * Uno que contradice lo que dijo, sí.
 */
export function fitsAsOption(command: Command, input: CheckInput): boolean {
  const context = { ...contextOf(input), open: true };
  const { refused, clauses } = readPhrase(input.said, context.pieces);
  if (refused && clauses.length === 0) return false;
  return clauses.some((clause) => inspect(command, clause, context).length === 0);
}

const blocked = (text: string): Judgement => ({ problems: [text], ask: null });
const objectKey = (clause: Clause): string =>
  objectsOf(clause)
    .map((item) => item.candidates.map((piece) => piece.id).join())
    .sort()
    .join("|");
const objectsOf = (clause: Clause): Mention[] =>
  clause.mentions.filter((item) => item.role === "object");

interface Context extends CheckInput {
  pieces: Piece[];
  byId: ReadonlyMap<string, Piece>;
  /** Lo que decía la pregunta que está contestando. */
  question: Clause | null;
  open: boolean;
}

function contextOf(input: CheckInput): Context {
  const pieces = piecesOf(input.doc);
  const refuses = /^\s*(?:no|tampoco)\b/.test(plain(input.said));
  const question = input.asked && !refuses ? joined(readPhrase(input.asked, pieces).clauses) : null;
  return {
    ...input,
    pieces,
    byId: new Map(pieces.map((piece) => [piece.id, piece])),
    question,
    open: false,
  };
}

function inspect(command: Command, said: Clause, context: Context): Problem[] {
  if (command.verb === "raw") return [{ text: "No uses operaciones directas." }];
  const missing = idsOf(command).filter((id) => !context.byId.has(id));
  if (missing.length > 0) {
    return missing.map((id) => ({ text: `No existe ninguna pieza con id "${id}".` }));
  }
  const acted = actedOn(command);
  const wrongKind = acted
    .map((id) => context.byId.get(id) as Piece)
    .filter((piece) => !ALLOWED[command.verb as keyof typeof ALLOWED].includes(piece.type))
    .map(({ id, name }) => ({ text: `"${command.verb}" no se puede usar en "${id}" (${name}).` }));
  if (new Set(acted).size !== acted.length) wrongKind.push({ text: "Hay piezas repetidas." });
  const impossible = [...wrongKind, ...sense(command, context).map((text) => ({ text }))];
  if (impossible.length > 0) return impossible;

  const clause = answered(said, context.question);
  if (command.verb === "set_part") return partProblems(command, clause, context);
  const either = context.open ? null : wideOrMoved(acted, clause, context);
  if (either) return [either];
  return [
    ...verbProblems(command, clause),
    ...(command.verb === "set_ceiling"
      ? ceilingProblems(command, clause, context)
      : acted.flatMap((id) => actedProblems(command, id, clause, context))),
    ...evidence(command, clause, context),
  ];
}

/** "Ventana de 80 a la izquierda", sin verbo: de 80 de ancho o correrla 80. Se ofrecen las dos. */
function wideOrMoved(
  acted: readonly string[],
  clause: Clause,
  { byId, taught, lessons }: Context,
): Problem | null {
  const [id, another] = acted;
  const [side, second] = clause.sides;
  const [quantity, more] = clause.quantities;
  if (!id || another || !side || second || !quantity || more || !isSized(clause)) return null;
  if (clause.words.some(isVerb) || changeOf(clause.text) === "plus") return null;
  const text = "Puede ser su ancho o cuánto correrla: pregunta cuál de las dos.";
  const mm = toMm(quantity, { typical: null, taught: taught ?? taughtUnit(lessons) });
  const range = LIMIT[byId.get(id)?.type ?? "note"]?.width;
  if (mm === null || !range || mm < range.min || mm > range.max) return { text };
  const commands: Command[] = [
    { verb: "resize", id, dimension: "width", mm },
    { verb: "move_by", id, direction: side, mm },
  ];
  return { text, ask: { text: "¿La dejo de esa medida o la corro?", commands } };
}

/** Contestando una pregunta, lo que no repite sale de ella. Dos lados en la pregunta no son ninguno. */
function answered(said: Clause, question: Clause | null): Clause {
  if (!question) return said;
  return {
    ...said,
    text: `${said.text} ${question.text}`,
    words: said.quantities.length > 0 ? said.words : [...said.words, ...question.words],
    quantities: said.quantities.length > 0 ? said.quantities : question.quantities,
    sides: said.sides.size > 0 || question.sides.size > 1 ? said.sides : question.sides,
    mentions: said.mentions.length > 0 ? said.mentions : question.mentions,
  };
}

/** Piezas que la orden cambia. */
export function actedOn(command: Command): string[] {
  switch (command.verb) {
    case "raw":
    case "add_wall":
    case "add_service":
      return [];
    case "set_floor":
      return command.at.kind === "level" ? [command.at.id] : [];
    case "distribute":
      return command.ids;
    case "set_ceiling":
      return command.space_id === undefined ? [] : [command.space_id];
    default:
      return [command.id];
  }
}

/** Todos los ids que nombra la orden, también las referencias. */
export function idsOf(command: Command): string[] {
  const ids = [...actedOn(command)];
  if (command.verb === "align") ids.push(command.with_id);
  if ((command.verb === "add_service" || command.verb === "link_service") && command.equipment_id) {
    ids.push(command.equipment_id);
  }
  if (command.verb === "add_service" && command.wall_id) ids.push(command.wall_id);
  if (command.verb === "set_floor" && command.to.kind === "fall" && command.to.service_id) {
    ids.push(command.to.service_id);
  }
  if (command.verb === "distribute" && command.along) ids.push(command.along);
  if (command.verb === "add_wall") {
    const { at } = command;
    if (at.kind === "beside") ids.push(at.wall_id);
    if (at.kind !== "point" && at.space_id) ids.push(at.space_id);
  }
  if (command.verb === "snap_to") {
    const { target } = command;
    if (target.kind === "wall") ids.push(target.wall_id);
    if (target.kind === "piece") ids.push(target.id);
    if (target.kind === "corner") {
      if (target.wall_a) ids.push(target.wall_a);
      if (target.wall_b) ids.push(target.wall_b);
    }
  }
  return ids;
}

// ---------- Qué hacer ----------

export const DELETE = /\b(?:borr|elimin|suprim)[a-z]*/;
/** "Saca la campana" es borrarla; "sácale 10" y "saca la campana 20 a la derecha", no. */
export const TAKE_OUT = /\b(?:quit|sac|saqu|bot)(?:a|e|ar|en|an)(?:me|nos)?(?:l[ao]s?)?\b/;
/** "Saca el refrigerador un poco" es correrlo; "borra la mitad del muro" no es borrarlo entero. */
const PARTLY =
  /\bun (?:poc|poq|pel|tant|pit|resto|pedaz|troz|tram|cach)[a-z]*|\b(?:mitad|parte|pedazo|trozo|tramo|apenas|casi)\b/;
const MOVE =
  /\b(?:corr|muev|mov|desplaz|desplac|tir|empuj|llev|acerc|acerqu|arrim|alej|separ|despeg|sub|baj|sac|saqu|pon|dej|pas)[a-z]*/;
export const TURN = /\b(?:gir|rot|volte|vuelta|enderez|orient|incl|lade)[a-z]*|\bgrados?\b/;
const CHANGE = /\b(?:cambi|reempla|sustitu)[a-z]*|\ben (?:vez|lugar) de\b/;
const BIGGER =
  /\b(?:agrand|ensanch|alarg|aument|estir|sum|crec|sub[aei])[a-z]*|\bmas (?:anch|larg|alt|grande|grues|profund)[a-z]*/;
export const SMALLER =
  /\b(?:achic|achiqu|angost|acort|reduc|reduzc|encog|encoj|recort|rebaj|quit|sac|saqu|baj[ae])[a-z]*|\bmas (?:angost|cort|chic|baj|delgad)[a-z]*/;
const EDGE = {
  chamfer: /\bcort|chaflan|bisel|ochav|\b45\b|diagonal/,
  round: /redond|\bcurv/,
  square: /\brect[ao]\b|cuadrad|escuadra|\bsin (?:corte|chaflan)/,
} as const;
const STATE = {
  demolish: /\bbot|\bdemol|\bdemuel|\bderrib|\btumb|\babajo\b/,
  new: /\bnuev|constru|por hacer|levant/,
  existing: /\bexist|ya esta|se queda|se mantiene|conserv/,
} as const;

function verbProblems(command: Command, clause: Clause): Problem[] {
  const { text, quantities, unknownObject } = clause;
  if (describes(clause)) {
    return [{ text: "Él cuenta cómo está, no pide cambiarlo: pregunta qué quiere hacer." }];
  }
  const no = (what: string): Problem[] => [{ text: `Él no pidió ${what}.` }];
  const takesOut = TAKE_OUT.test(text) && quantities.length === 0;
  if (unknownObject && /^(?:delete|set_state|replace)$/.test(command.verb)) {
    return [{ text: "Lo que nombró no está en el plano: pregunta a qué se refiere." }];
  }
  const goes =
    command.verb === "delete" || (command.verb === "set_state" && command.state === "demolish");
  if (goes && namesPart(text)) {
    return [{ text: "Habló de una parte de la pieza, no de la pieza entera: es set_part." }];
  }
  if (goes && PARTLY.test(text)) {
    return [{ text: "No pidió sacarla entera: pregunta si es correrla, achicarla o borrarla." }];
  }
  switch (command.verb) {
    case "delete":
      return DELETE.test(text) || takesOut ? [] : no("borrar nada");
    case "set_state":
      return STATE[command.state].test(text) || (command.state === "demolish" && takesOut)
        ? []
        : no(`marcarla como "${command.state}"`);
    case "rotate":
      return TURN.test(text) ? [] : no("girar nada");
    case "replace":
      return CHANGE.test(text) || /\bpon/.test(text) ? [] : no("cambiar un equipo por otro");
    case "set_edge":
      return EDGE[command.edge].test(text) ? [] : no(`un canto "${command.edge}"`);
    case "align":
      return /\baline|\bcentr|\bnivel|\bras\b|\benras|misma linea|parej/.test(text)
        ? []
        : no("alinear nada");
    case "distribute":
      return /\brepart|\bdistribu|\bespaci|equidist|parej|misma distancia/.test(text)
        ? []
        : no("repartir nada");
    case "set_ceiling":
      return /\bcielos?\b|\btechos?\b|\balturas?\b/.test(text) ? [] : no("cambiar un cielo");
    case "add_wall":
      return asksWall(text) ? [] : no("agregar un muro");
    case "move_by":
    case "snap_to": {
      const other =
        DELETE.test(text) ||
        takesOut ||
        CHANGE.test(text) ||
        (command.verb === "move_by" &&
          (TURN.test(text) ||
            BIGGER.test(text) ||
            SMALLER.test(text) ||
            /\baline|\bcentr[ae]/.test(text)));
      return other && !MOVE.test(text) ? no("mover nada") : [];
    }
    default:
      return [];
  }
}

// ---------- Qué pieza ----------

/** "Sácale las patas al mesón": las patas no son una pieza del plano, el mesón sí. */
function partProblems(
  command: Extract<Command, { verb: "set_part" }>,
  clause: Clause,
  context: Context,
): Problem[] {
  const wrong = partProblem(command, clause.text);
  if (wrong) return [{ text: wrong }];
  const mentions = clause.mentions
    .filter((item) => item.candidates.some((piece) => piece.type === "equipment"))
    // "Las patas al mesón" es del mesón, no hacia el mesón.
    .map((item): Mention => ({ ...item, role: "object" }));
  return actedProblems(command, command.id, { ...clause, mentions }, context);
}

function actedProblems(command: Command, id: string, clause: Clause, context: Context): Problem[] {
  const piece = context.byId.get(id) as Piece;
  const objects = objectsOf(clause);
  const swap = (pieces: readonly Piece[]): Command[] =>
    pieces.map((other) => ({ ...command, id: other.id }) as Command);
  if (objects.length > 0) {
    const groups = objects.map((item) => ({ item, pieces: narrow(item, context) }));
    const own = groups.find(({ pieces }) => pieces.includes(piece));
    if (!own) {
      const beside = context.open ? null : otherSide(piece, objects, swap, context);
      if (beside) return [beside];
      return [{ text: `"${id}" (${piece.name}) no es la pieza que nombró.` }];
    }
    return own.pieces.length === 1 || own.item.plural || context.open
      ? []
      : [which(piece.name, swap(own.pieces))];
  }
  if (pointsElsewhere(clause.text) && !context.asked) {
    return [{ text: "Habla de otra pieza, no de la seleccionada: pregunta cuál." }];
  }
  // Lo que tocó en 3D es el lugar, salvo que no haya nada más seleccionado.
  const chosen = context.selected.filter((item) => item.id !== context.hitId);
  const ids = chosen.length > 0 ? chosen.map((item) => item.id) : [context.hitId];
  if (!ids.includes(id)) {
    return context.open && ids[0] === undefined
      ? []
      : [
          {
            text: `"${id}" (${piece.name}) no está seleccionada y él no la nombró: usa la seleccionada o pregunta.`,
          },
        ];
  }
  const several =
    ids.length > 1 && !/^(?:distribute|align|snap_to)$/.test(command.verb) && !context.open;
  const plural = clause.words.some((word) => /[ae]l[ao]s$/.test(word));
  return several && !plural
    ? [which(null, swap(ids.map((item) => context.byId.get(item as string) as Piece)))]
    : [];
}

/** "La puerta de la derecha", y la única está a la izquierda: es esa, o lo que sí hay a ese lado. */
function otherSide(
  piece: Piece,
  objects: readonly Mention[],
  swap: (pieces: readonly Piece[]) => Command[],
  context: Context,
): Problem | null {
  const [object, another] = objects;
  if (!object?.side || another) return null;
  const { side } = object;
  if (!narrow({ ...object, side: null }, context).includes(piece)) return null;
  const there = context.pieces.filter(
    (other) => other.type === piece.type && other !== piece && isOnSide(other, side, context),
  );
  const commands = swap([piece, ...there]);
  const text = `"${piece.id}" (${piece.name}) no está al lado que dijo: pregunta cuál.`;
  return there.length > 0 && commands.length <= MAX_OPTIONS
    ? { text, ask: { text: "A ese lado no hay ninguna. ¿Cuál es?", commands } }
    : { text };
}

function which(name: string | null, commands: Command[]): Problem {
  const text = `Hay ${commands.length} piezas que pueden ser: pregunta cuál.`;
  return commands.length <= MAX_OPTIONS
    ? { text, ask: { text: name ? `Hay más de una (${name}). ¿Cuál es?` : "¿Cuál es?", commands } }
    : { text };
}

/** Lo que se nombra como referencia: "a la campana", "al muro de la izquierda". */
function referenceProblems(
  command: Command,
  target: string,
  put: (id: string) => Command,
  clause: Clause,
  context: Context,
): Problem[] {
  const [actedId] = actedOn(command);
  const acted = context.byId.get(actedId ?? "");
  const wanted = context.byId.get(target) as Piece;
  if (context.selected.some((item) => item.id === target) || context.hitId === target) return [];
  const groups = clause.mentions
    .map((item) => ({
      item,
      pieces: narrow(item, context, { except: actedId, from: acted }),
    }))
    .filter(({ pieces }) => pieces.length > 0);
  const own = groups.find(({ pieces }) => pieces.includes(wanted));
  if (own && (own.pieces.length === 1 || context.open)) return [];
  const walls = own?.pieces.every((piece) => piece.type === "wall");
  if (own && walls && acted) {
    const near = (["left", "right", "up", "down"] as const).flatMap((side) => {
      const wall = wallOn(side, acted, own.pieces, context.doc, context.view);
      return wall ? [wall] : [];
    });
    if (near.length > 1) {
      const commands = near.map((wall) => put(wall.id));
      return [{ text: "No dijo cuál muro: pregunta.", ask: { text: "¿A cuál muro?", commands } }];
    }
  }
  if (own)
    return [
      which(
        wanted.name,
        own.pieces.map((piece) => put(piece.id)),
      ),
    ];
  return [{ text: `Él no nombró "${target}" (${wanted.name}) como referencia: pregunta cuál.` }];
}

function ceilingProblems(
  command: Extract<Command, { verb: "set_ceiling" }>,
  clause: Clause,
  context: Context,
): Problem[] {
  const spaces = context.pieces.filter((piece) => piece.type === "space");
  const named = clause.mentions.flatMap((item) =>
    item.candidates.filter((piece) => piece.type === "space"),
  );
  const chosen = context.selected.flatMap(({ id, type }) =>
    type === "space" ? [id] : type === "ceiling" ? [context.doc.ceilings[id]?.space_id] : [],
  );
  const wanted = named.length > 0 ? named.map((piece) => piece.id) : chosen;
  if (wanted.length > 0) {
    return wanted.includes(command.space_id)
      ? []
      : [{ text: `Dijo de qué recinto: usa space_id "${wanted.join('" o "')}".` }];
  }
  if (/\btod[oa]s?\b|\bgeneral\b|\bplano\b/.test(clause.text)) {
    return command.space_id === undefined ? [] : [{ text: "Es para todo el plano: sin space_id." }];
  }
  if (context.open || spaces.length < 2) return [];
  const whole = { ...command };
  delete whole.space_id;
  const commands = [...spaces.map((space) => ({ ...command, space_id: space.id })), whole];
  const text = "No dijo de qué recinto: pregunta.";
  return commands.length <= MAX_OPTIONS
    ? [{ text, ask: { text: "¿El cielo de qué recinto?", commands } }]
    : [{ text }];
}

// ---------- Lo que no puede ser, diga lo que diga la frase ----------

function sense(command: Command, { byId }: Context): string[] {
  const typeOf = (id: string): PieceType | undefined => byId.get(id)?.type;
  switch (command.verb) {
    case "move_by":
      return command.mm > 0 ? [] : ["La distancia tiene que ser mayor que 0."];
    case "snap_to": {
      const { target } = command;
      const walls =
        target.kind === "wall"
          ? [target.wall_id]
          : target.kind === "corner"
            ? [target.wall_a, target.wall_b].filter((id) => id !== undefined)
            : [];
      const wrong = walls.filter((id) => typeOf(id) !== "wall");
      if (wrong.length > 0) return [`"${wrong.join(", ")}" no es un muro.`];
      if (target.kind === "corner" && walls.length === 1) {
        return ["Una esquina lleva dos muros, o ninguno si es la más cercana."];
      }
      if (target.kind === "corner" && walls.length === 2 && walls[0] === walls[1]) {
        return ["Una esquina lleva dos muros distintos."];
      }
      return target.kind === "piece" && target.id === command.id
        ? ["Una pieza no se puede arrimar a sí misma."]
        : [];
    }
    case "align":
      return command.id === command.with_id ? ["Una pieza no se puede alinear consigo misma."] : [];
    case "rotate":
      return command.by_deg === 0 ? ["El giro no puede ser 0."] : [];
    case "resize": {
      const type = typeOf(command.id);
      const range = type && LIMIT[type]?.[command.dimension];
      if (!range) return [`"${command.dimension}" no es una medida de "${command.id}".`];
      return command.mm < range.min || command.mm > range.max
        ? [
            `${command.mm} mm no es posible en "${command.dimension}": va de ${range.min} a ${range.max}.`,
          ]
        : [];
    }
    case "add_wall":
      return command.at.kind === "beside" && typeOf(command.at.wall_id) !== "wall"
        ? [`"${command.at.wall_id}" no es un muro.`]
        : [];
    case "set_ceiling": {
      const { min, max } = LIMITS.ceilingHeightMm;
      const heights = [command.h, ...(command.to ? [command.to.h] : [])];
      return heights.some((h) => h < min || h > max)
        ? [`La altura de un cielo va de ${min} a ${max} mm.`]
        : [];
    }
    default:
      return [];
  }
}

// ---------- Medidas, ángulos y lados ----------

export const OPPOSITE = { left: "right", right: "left", up: "down", down: "up" } as const;

function evidence(command: Command, clause: Clause, context: Context): Problem[] {
  const { text } = clause;
  const lengths = clause.quantities.filter((quantity) => quantity.unit !== "deg");
  const taught = context.taught ?? taughtUnit(context.lessons);

  /** `put` arma la misma orden con otra medida, para poder preguntar la unidad. */
  const length = (
    mm: number,
    put: (mm: number) => Command,
    typical: Range | null = null,
    final: (mm: number) => number = (value) => value,
    pick: (readings: number[]) => number[] = (readings) => readings,
  ): Problem[] => {
    const same = (value: number): boolean => Math.abs(final(value) - mm) < 1;
    const clear = lengths.flatMap((quantity) => toMm(quantity, { typical, taught }) ?? []);
    // Dictado sin comas, "60 no 70" es una corrección o una negación: no hay cómo saberlo.
    if (!context.open && clear.length === 2 && /# no #/.test(text)) {
      const commands = clear.map((value) => put(final(value)));
      const ask = { text: "¿Cuál de las dos medidas?", commands };
      return [{ text: "No está claro cuál de las dos medidas vale: pregunta.", ask }];
    }
    if (clear.some(same)) return [];
    if (lengths.length === 0) {
      return context.open
        ? []
        : [{ text: `Él no dijo ninguna medida y pusiste ${mm} mm: pregunta cuánto.` }];
    }
    const unclear = lengths.filter((quantity) => toMm(quantity, { typical, taught }) === null);
    if (unclear.length === 0) {
      const right = [...new Set(clear.map(final))].join(", ");
      return [{ text: `${mm} mm no es lo que dijo. Lo que dijo son ${right} mm.` }];
    }
    const readings = pick(unclear.flatMap((quantity) => readingsMm(quantity, typical)));
    if (lengths.length === 1 && readings.length === 1) {
      const right = final(readings[0] as number);
      return same(readings[0] as number)
        ? []
        : [{ text: `${mm} mm no es lo que dijo. Lo que dijo son ${right} mm.` }];
    }
    if (context.open && readings.some(same)) return [];
    const problem = "La unidad del número no está clara: pregunta, con una opción por unidad.";
    const commands = readings.map((value) => put(final(value)));
    return lengths.length === 1 && commands.length > 1 && commands.length <= MAX_OPTIONS
      ? [{ text: problem, ask: { text: "No me quedó clara la medida. ¿Cuál es?", commands } }]
      : [{ text: problem }];
  };

  switch (command.verb) {
    case "move_by":
      if (lengths.length === 1 && isSized(clause)) {
        return [{ text: "Esa medida dice cuál pieza es, no cuánto correrla: pregunta cuánto." }];
      }
      return [
        ...length(command.mm, (mm) => ({ ...command, mm })),
        ...sideProblems(command, clause, context),
      ];
    case "snap_to":
      return snapProblems(command, clause, context, length, lengths);
    case "align":
      return referenceProblems(
        command,
        command.with_id,
        (with_id) => ({ ...command, with_id }),
        clause,
        context,
      );
    case "distribute":
      return command.along
        ? referenceProblems(
            command,
            command.along,
            (along) => ({ ...command, along }),
            clause,
            context,
          )
        : [];
    case "add_wall": {
      const { at, length: long, thickness } = command;
      // "Un muro" es el nuevo: no dice desde cuál se mide.
      const others = { ...clause, mentions: clause.mentions.filter((item) => !item.any) };
      return [
        ...(long === undefined ? [] : length(long, (mm) => ({ ...command, length: mm }))),
        ...(thickness === undefined
          ? []
          : length(
              thickness,
              (mm) => ({ ...command, thickness: mm }),
              typicalSize("wall", "thickness"),
            )),
        ...(at.kind === "beside"
          ? [
              ...length(at.gap, (gap) => ({ ...command, at: { ...at, gap } })),
              ...referenceProblems(
                command,
                at.wall_id,
                (wall_id) => ({ ...command, at: { ...at, wall_id } }),
                others,
                context,
              ),
            ]
          : []),
      ];
    }
    case "set_edge":
      return command.mm === undefined ? [] : length(command.mm, (mm) => ({ ...command, mm }));
    case "rotate":
      return turnProblems(command, clause, context);
    case "replace":
      return labelProblems(command.label, text, context.byId.get(command.id)?.name ?? "");
    case "resize":
      return resizeProblems(command, clause, context, length);
    case "set_ceiling": {
      const typical = typicalSize("space", "height");
      const { to } = command;
      return [
        ...length(command.h, (h) => ({ ...command, h }), typical),
        ...(to ? length(to.h, (h) => ({ ...command, to: { ...to, h } }), typical) : []),
        ...(to && !context.open && !clause.sides.has(to.direction)
          ? [{ text: "Él no dijo hacia qué lado sube o baja el cielo: pregunta." }]
          : []),
      ];
    }
    default:
      return [];
  }
}
type LengthCheck = (
  mm: number,
  put: (mm: number) => Command,
  typical?: Range | null,
  final?: (mm: number) => number,
  pick?: (readings: number[]) => number[],
) => Problem[];

function sideProblems(
  command: Extract<Command, { verb: "move_by" }>,
  clause: Clause,
  context: Context,
): Problem[] {
  // Si dijo un lado, manda ese. "Hacia la campana" solo vale cuando no dijo ninguno.
  const sides = clause.sides.size > 0 ? clause.sides : towardNamed(command.id, clause, context);
  const upright = command.direction === "up" || command.direction === "down";
  const piece = context.byId.get(command.id) as Piece;
  // En 3D quien calcula ya sabe que arriba es altura.
  if (upright && context.view.kind === "plan" && mayMeanHeight(piece, clause.text, context)) {
    return [{ text: "Subir o bajar eso es cambiarle la altura: ponlo en beyond." }];
  }
  if (!context.open && sides.size > 1) {
    const commands = [...sides].map((direction) => ({ ...command, direction }));
    const ask = { text: "¿Hacia qué lado?", commands };
    return [{ text: "Dijo más de un lado: pregunta cuál.", ask }];
  }
  if (sides.has(command.direction)) return [];
  if (sides.size > 0) {
    return [{ text: `La dirección "${command.direction}" no es la que dijo.` }];
  }
  return context.open ? [] : [{ text: "Él no dijo hacia qué lado: pregunta." }];
}

/** "Acércala a la campana": el lado sale de dónde está lo que nombró. */
function towardNamed(id: string, { text, mentions }: Clause, context: Context): Set<Direction> {
  const piece = context.byId.get(id) as Piece;
  const away = /\balej|\bsepar|\bdespeg/.test(text);
  const toward = /\bacerc|\bacerqu|\barrim|\bhacia\b|\bpara\b|\bpa\b/.test(text);
  if (!away && !toward) return new Set();
  const named = mentions
    .filter((item) => item.role === "reference")
    .map((item) => narrow(item, context, { except: id, from: piece }))
    .filter((pieces) => pieces.length > 0 && pieces.every((other) => other.type !== "wall"));
  const [only] = named;
  if (named.length !== 1 || only?.length !== 1) return new Set();
  const other = only[0] as Piece;
  const [from, to] = away ? [other.at, piece.at] : [piece.at, other.at];
  return new Set([screenSide(from, to, context.view)]);
}

function snapProblems(
  command: Extract<Command, { verb: "snap_to" }>,
  clause: Clause,
  context: Context,
  length: LengthCheck,
  lengths: readonly Quantity[],
): Problem[] {
  const { target, gap, angle } = command;
  const problems: Problem[] = [];
  if (gap) {
    problems.push(...length(gap, (mm) => ({ ...command, gap: mm })));
    // "Acércala 20 a la campana" dice cuánto correrla; "a 20 de la campana", a qué distancia queda.
    if (/(?<!\ba (?:unos |unas |como )?)# (?:mas )?(?:a|al|hacia) /.test(clause.text)) {
      problems.push({ text: "Dijo cuánto correrla, no a qué distancia dejarla: es move_by." });
    }
  } else if (lengths.length > 0 && !angle && target.kind !== "point" && !context.open) {
    problems.push({ text: "Dijo una distancia y no la usaste: va en gap." });
  }
  if (angle) problems.push(...angleProblems(angle, clause, context));
  if (target.kind === "wall") {
    const put = (wall_id: string): Command => ({ ...command, target: { ...target, wall_id } });
    problems.push(...referenceProblems(command, target.wall_id, put, clause, context));
  }
  if (target.kind === "piece") {
    const put = (id: string): Command => ({ ...command, target: { ...target, id } });
    problems.push(...referenceProblems(command, target.id, put, clause, context));
  }
  if (target.kind === "corner") problems.push(...cornerProblems(target, clause, context));
  return problems;
}

function cornerProblems(
  target: { wall_a?: string | undefined; wall_b?: string | undefined; where?: string | undefined },
  { words, text }: Clause,
  { open, selected }: Context,
): Problem[] {
  if (!/\besquina|\brincon/.test(text)) return [{ text: "Él no habló de ninguna esquina." }];
  if (target.wall_a && target.wall_b) {
    const chosen = new Set(selected.map((item) => item.id));
    return open || (chosen.has(target.wall_a) && chosen.has(target.wall_b))
      ? []
      : [{ text: "Para decir cuál esquina usa where, o nada si es la más cercana." }];
  }
  const at = words.findIndex((word) => /^(?:esquina|rincon)/.test(word));
  const heard = [...words.slice(at), ...words.slice(0, at)];
  const upright = heard.find((word) => /^(?:arriba|fondo|abajo|adelante)$/.test(word));
  const across = heard.map(sideOf).find((side) => side === "left" || side === "right");
  if (!upright && !across) {
    return target.where && !open ? [{ text: "No dijo cuál esquina: va sin where." }] : [];
  }
  const vertical = upright ? (/^(?:arriba|fondo)$/.test(upright) ? "top" : "bottom") : "";
  const fits =
    target.where !== undefined &&
    target.where.startsWith(vertical) &&
    target.where.endsWith(across ?? "");
  if (upright && across) {
    return fits ? [] : [{ text: `Dijo cuál esquina: where es "${vertical}_${across}".` }];
  }
  return open && fits ? [] : [{ text: "Hay dos esquinas a ese lado: pregunta cuál." }];
}

function angleProblems(
  degrees: number,
  { quantities, text }: Clause,
  { open }: Context,
): Problem[] {
  const said = quantities.filter((item) => item.unit === null || item.unit === "deg");
  if (said.some((item) => item.value === Math.abs(degrees))) return [];
  const turns = /cuarto de vuelta/.test(text)
    ? 90
    : /vuelta (?:entera|completa)/.test(text)
      ? 360
      : 180;
  if (/\bvuelta\b/.test(text) && Math.abs(degrees) === turns) return [];
  if (open && said.length === 0) return [];
  return [{ text: `Él no dijo ${degrees} grados: pregunta cuánto, o quita el ángulo.` }];
}

function turnProblems(
  command: Extract<Command, { verb: "rotate" }>,
  clause: Clause,
  context: Context,
): Problem[] {
  const wrongAngle = angleProblems(command.by_deg, clause, context);
  if (wrongAngle.length > 0) return wrongAngle;
  const half = Math.abs(command.by_deg) % 180 === 0;
  const { text } = clause;
  const against = /contra (?:el |las? )?(?:reloj|manecillas|agujas)|antihorari/.test(text);
  const clock = !against && /\breloj\b|\bhorario\b|\bmanecillas\b/.test(text);
  const left = against || clause.sides.has("left");
  const right = clock || clause.sides.has("right");
  if (half || context.open) {
    return !half && left !== right && left !== command.by_deg < 0 ? [WRONG_TURN] : [];
  }
  if (left !== right) return left === command.by_deg < 0 ? [] : [WRONG_TURN];
  // "Gírala 90" es a la derecha, igual que en las reglas sin IA. Otro ángulo hay que preguntarlo.
  if (command.by_deg > 0 && command.by_deg % 90 === 0) return [];
  const size = Math.abs(command.by_deg);
  return [
    {
      text: "No dijo hacia qué lado girar: pregunta.",
      ask: {
        text: "¿Hacia qué lado la giro?",
        commands: [-size, size].map((by_deg) => ({ ...command, by_deg })),
      },
    },
  ];
}
const WRONG_TURN: Problem = {
  text: "Ese giro es hacia el otro lado: a la derecha es positivo; a la izquierda, negativo.",
};

/** El nombre del equipo nuevo sale de lo que dijo después de "por". */
function labelProblems(label: string, text: string, current: string): Problem[] {
  const after = / por (?!favor)(.*)$/.exec(text)?.[1] ?? text;
  const said = new Set(nameTokens(after));
  const wanted = nameTokens(label);
  const invented = wanted.length === 0 || wanted.some((word) => !said.has(word));
  return invented || plain(label) === plain(current)
    ? [{ text: `"${label}" no es el equipo nuevo que nombró.` }]
    : [];
}

// ---------- Tamaños ----------

const SIZE_WORDS: ReadonlyArray<[RegExp, readonly Dimension[]]> = [
  [/\banch[oa]s?\b|\bangost|\bensanch/, ["width"]],
  [/(?<!(?:hacia|del|en) (?:el )?)\bfondo\b|\bprofund/, ["depth"]],
  [/\balt[oa]s?\b|\baltura\b/, ["height", "drop", "head"]],
  [/\bespesor|\bgrosor|\bgrues|\bdelgad/, ["thickness"]],
  [/\blarg[oa]\b|\balarg|\bacort|\bcort[oa]\b/, ["length", "width"]],
  [/\bantepecho/, ["sill"]],
  [/\bdintel/, ["head"]],
  [/\bbaj[ae]|\bcuelg|\bdescuelg/, ["drop"]],
];
type Change = "final" | "plus" | "minus";

/** Medidas de las que habla la frase. */
export const saidDimensions = (text: string): Dimension[] =>
  SIZE_WORDS.flatMap(([word, dimensions]) => (word.test(text) ? dimensions : []));

/** "20 más ancha" suma, "20 menos" resta y "que tenga 90" es la medida final. */
export function changeOf(text: string, dimension?: Dimension): Change {
  const heard = text.replaceAll(/\bno mas\b|\bnada mas\b|\bmas o menos\b/g, "");
  if (/# (?:de )?mas\b|\bmas #/.test(heard)) return "plus";
  if (/# (?:de )?menos\b|\bmenos #/.test(heard)) return "minus";
  if (/\b(?:a|de|en|hasta|con|tenga|mida|mide|sea|quede|son) (?:unos |unas |como )*#/.test(heard)) {
    return "final";
  }
  if (dimension === "drop") {
    // Una cenefa que baja más es más alta: "bájala 5" suma; "que baje 35" es la medida final.
    if (/\bbaj[ae]l[ao]/.test(heard) || /^(?!.*\bque\b).*\bbaj[ae]\b/.test(heard)) return "plus";
    return /\bsub[aei]/.test(heard) ? "minus" : "final";
  }
  if (BIGGER.test(heard)) return "plus";
  return SMALLER.test(heard) ? "minus" : "final";
}

function resizeProblems(
  command: Extract<Command, { verb: "resize" }>,
  clause: Clause,
  context: Context,
  length: LengthCheck,
): Problem[] {
  const { text } = clause;
  const { id, dimension, keep } = command;
  const type = context.byId.get(id)?.type;
  const said = saidDimensions(text);
  const problems: Problem[] = [];
  // Una puerta "de un metro" es de ancho; en lo demás hay que decir cuál medida.
  const usual =
    (type === "opening" && dimension === "width") ||
    (changeOf(text, dimension) === "final" &&
      !leavesAway(text) &&
      onlySensible(type, dimension, command.mm));
  if (said.length > 0 ? !fitsWord(said, dimension, type) : !usual && !context.open) {
    problems.push({
      text:
        said.length > 0
          ? `"${dimension}" no es la medida que dijo.`
          : "No dijo qué medida cambiar (ancho, fondo, alto): pregunta.",
    });
  }
  const now = currentSize(context.doc, id, dimension);
  const change = changeOf(text, dimension);
  const times = /\bdoble\b/.test(text) ? 2 : /\bmitad\b/.test(text) ? 0.5 : null;
  if (times !== null) {
    if (now === null || Math.abs(now * times - command.mm) >= 1) {
      problems.push({ text: "No es el doble o la mitad de lo que mide ahora." });
    }
  } else if (change !== "final" && isSized(clause)) {
    problems.push({ text: "Esa medida dice cuál pieza es, no cuánto cambiarla: pregunta cuánto." });
  } else if (goesAgainst(text, dimension, now, command.mm)) {
    problems.push({ text: `Pidió lo contrario: hoy mide ${now} mm. Pregunta cuánto debe quedar.` });
  } else if (change !== "final" && now === null) {
    problems.push({ text: "No se sabe cuánto mide ahora: pregunta cuánto debe quedar." });
  } else {
    const base = now ?? 0;
    const final = (mm: number): number =>
      change === "plus" ? base + mm : change === "minus" ? base - mm : mm;
    const typical = change === "final" ? typicalSize(type, dimension) : null;
    const either = twoWays(text, type, dimension, base, context, clause);
    if (either.length > 1 && !context.open) {
      const commands = either.map((mm) => ({ ...command, mm }));
      const question =
        dimension === "drop" ? "¿Hasta dónde baja la cenefa?" : "¿De qué medida queda?";
      const ask = { text: question, commands };
      return [...problems, { text: "Puede ser hasta ahí o eso de más: pregunta.", ask }];
    }
    if (either.includes(command.mm)) return problems;
    if (isHeight(text, dimension, [command.mm])) {
      const height = "Esa es la altura a la que llega la cenefa, no cuánto baja: ponlo en beyond.";
      return [...problems, { text: height }];
    }
    problems.push(
      ...length(
        command.mm,
        (mm) => ({ ...command, mm }),
        typical,
        final,
        (all) => usualOnly(all, final, type, dimension),
      ),
    );
  }
  const across = [...clause.sides].filter((side) => side === "left" || side === "right");
  if (!keep && !context.open && dimension === "width" && across.length === 1) {
    problems.push({ text: "Dijo hacia qué lado crece: pon en keep el lado que se queda quieto." });
  }
  if (keep && clause.sides.size > 0) {
    // "Más ancha hacia la derecha": lo que no se mueve es la izquierda.
    const fixed = /\bquiet|\bfij|\bmanten|\bsin mover/.test(text);
    if (!clause.sides.has(fixed ? keep : OPPOSITE[keep])) {
      problems.push({ text: `keep "${keep}" no calza con el lado que dijo.` });
    }
  }
  return problems;
}

/**
 * "Baja la cenefa 40": 40 más de lo que baja hoy o, si eso ya es más que ahora, 40 en total.
 * Vacío: la frase no tiene esa duda.
 */
function lowered(
  text: string,
  dimension: Dimension,
  now: number,
  { taught, lessons }: Pick<CheckInput, "taught" | "lessons">,
  { quantities }: Pick<Clause, "quantities">,
): number[] {
  const [quantity, another] = quantities;
  const plainOrder =
    /\bbaj[ae] /.test(text) &&
    !/\b(?:que|mas|menos|a|en|de|hasta) (?:unos )?#|\bque\b|# mas/.test(text);
  if (dimension !== "drop" || !plainOrder || !quantity || another || now === 0) return [];
  const mm = toMm(quantity, { typical: null, taught: taught ?? taughtUnit(lessons) });
  if (mm === null) return [];
  return mm > now ? [mm, now + mm] : [now + mm];
}

/**
 * "Agranda la puerta 90" puede ser hasta 90 o 90 más, si las dos se pueden. "Agranda la ventana 20",
 * no: ninguna queda de 20. Vacío: la frase no tiene esa duda.
 */
export function twoWays(
  text: string,
  type: PieceType | undefined,
  dimension: Dimension,
  now: number,
  units: Pick<CheckInput, "taught" | "lessons">,
  clause: Pick<Clause, "quantities">,
): number[] {
  if (dimension === "drop") return lowered(text, dimension, now, units, clause);
  const [quantity, another] = clause.quantities;
  const change = changeOf(text, dimension);
  if (!quantity || another || now === 0 || change === "final" || !RESIZES.test(text)) return [];
  if (/\bmas\b|\bmenos\b/.test(text)) return [];
  const typical = typicalSize(type, dimension);
  const mm = toMm(quantity, { typical: null, taught: units.taught ?? taughtUnit(units.lessons) });
  if (mm === null || !typical || mm < typical.min || mm > typical.max) return [];
  // Nadie achica una ventana de 1,80 hasta 30: eso son 30 menos.
  if (change === "plus" ? mm < now : mm > now || mm * 3 < now) return [];
  return [mm, change === "plus" ? now + mm : now - mm];
}
/** "Agranda la puerta", no "agrándale 90", que siempre es de más. */
const RESIZES =
  /\b(?:agrand|ensanch|alarg|alargu|aument|estir|achic|achiqu|angost|acort|reduc|reduzc|encog|encoj)(?:a|e|ar|er|ir)(?:l[ao])?\b/;

/** "La ventana de 80": la medida va pegada al nombre. */
export const isSized = ({ mentions }: Pick<Clause, "mentions">): boolean =>
  mentions.some((item) => item.role === "object" && item.sized);

/** "Deja el refrigerador a 20": a esa distancia, no de ese ancho. */
export const leavesAway = (text: string): boolean =>
  /\bdej[ae]/.test(text) && !/\b(?:de|en|tenga|mida|quede) (?:unos |unas |como )*#/.test(text);

/** "Agranda la ventana a 90" y hoy mide 1,80: una de las dos cosas está mal dicha. */
export function goesAgainst(
  text: string,
  dimension: Dimension,
  now: number | null,
  mm: number,
): boolean {
  // Una cenefa que "baja" más es más alta.
  if (now === null || dimension === "drop") return false;
  const [bigger, smaller] = [BIGGER.test(text), SMALLER.test(text)];
  return bigger !== smaller && (bigger ? mm < now : mm > now);
}

/** "La cenefa baja a 2,20" es del piso: ninguna cuelga tanto. */
export const isHeight = (text: string, dimension: Dimension, mms: readonly number[]): boolean =>
  dimension === "drop" &&
  /\b(?:a|en|hasta) (?:los |unos )?#/.test(text) &&
  mms.some((mm) => mm > (typicalSize("soffit", "drop")?.max ?? 0));

/** Si una sola lectura deja la pieza de un tamaño normal, es esa: "5 más" no son 5 metros. */
export function usualOnly(
  readings: number[],
  final: (mm: number) => number,
  type: PieceType | undefined,
  dimension: Dimension,
): number[] {
  const range = typicalSize(type, dimension);
  const usual = readings.filter(
    (mm) => range !== null && final(mm) >= range.min && final(mm) <= range.max,
  );
  return usual.length === 1 ? usual : readings;
}

/** Sin decir cuál medida, "de dos metros" en un equipo solo puede ser el ancho. */
function onlySensible(type: PieceType | undefined, dimension: Dimension, mm: number): boolean {
  if (type !== "equipment" || (dimension !== "width" && dimension !== "depth")) return false;
  const fits = (other: Dimension): boolean => {
    const range = typicalSize(type, other);
    return range !== null && mm >= range.min && mm <= range.max;
  };
  return fits(dimension) && !fits(dimension === "width" ? "depth" : "width");
}

function fitsWord(said: readonly Dimension[], dimension: Dimension, type?: PieceType): boolean {
  if (!said.includes(dimension)) return false;
  // "De largo" es el ancho en un mesón, pero en un muro es el largo.
  const onlyLong = dimension === "width" && said.includes("length") && !said.includes("depth");
  return !(onlyLong && type === "wall");
}

/** Medida actual, para "20 más ancha" o "la mitad". null: no se sabe. */
export function currentSize(doc: PlanDoc, id: string, dimension: Dimension): number | null {
  const item = doc.equipment[id];
  if (item) {
    if (dimension === "width") return item.footprint.w;
    if (dimension === "depth") return item.footprint.d;
    return dimension === "height" ? (item.height ?? null) : null;
  }
  const opening = doc.openings[id];
  if (opening) {
    if (dimension === "width") return opening.width;
    if (dimension === "sill") return opening.sill ?? null;
    return dimension === "head" ? (opening.head ?? null) : null;
  }
  const wall = doc.walls[id];
  if (wall) {
    if (dimension === "thickness") return wall.thickness;
    if (dimension === "length") return Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    return dimension === "height" ? (wall.height ?? null) : null;
  }
  const point = doc.services?.[id];
  if (point) {
    const { host, run } = point;
    if (dimension === "height") return host.on === "wall" ? (host.z ?? null) : null;
    if (run === undefined || host.on === "wall") return null;
    if (dimension === "width") return run.width;
    return dimension === "length" ? Math.hypot(run.to.x - host.at.x, run.to.y - host.at.y) : null;
  }
  const soffit = doc.soffits[id];
  return soffit && (dimension === "drop" || dimension === "height") ? soffit.drop : null;
}
