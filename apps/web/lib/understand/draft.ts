import type { Command, Direction } from "@arquiagent/plan-contract";

import {
  changeOf,
  type CheckInput,
  currentSize,
  DELETE,
  fitsAsOption,
  judge,
  goesAgainst,
  isHeight,
  isSized,
  leavesAway,
  LIMIT,
  MAX_OPTIONS,
  OPPOSITE,
  saidDimensions,
  SMALLER,
  TAKE_OUT,
  TURN,
  twoWays,
  usualOnly,
} from "./check.ts";
import { describePiece, humanMm, of, TOWARD } from "./labels.ts";
import { type Clause, isVerb, type Mention, pointsElsewhere, readPhrase } from "./phrase.ts";
import { onScreen, type Piece, piecesOf } from "./pieces.ts";
import { plain, type Quantity, readingsMm, toMm } from "./quantities.ts";
import { type Dimension, type Range, typicalSize } from "./sizes.ts";
import { taughtUnit } from "./taught.ts";
import { mayMeanHeight, narrow, wallOn } from "./which.ts";

/**
 * Arma la orden desde la frase, sin IA. Está clara solo si la frase PRUEBA que es una orden
 * (`Clause.order`), se entendieron todas las palabras y no falta nada; si falta un solo dato, trae una
 * orden completa por cada respuesta posible, para tocarlas. Todo pasa después por la misma revisión
 * que lo que contesta la IA (`check.ts`).
 */
export type Draft =
  | { kind: "clear"; commands: Command[] }
  /** `sure`: es una orden y entendió todas las palabras, así que se puede preguntar sin consultar a la IA. */
  | { kind: "ask"; text: string; commands: Command[]; sure: boolean };

export function draftOf(input: CheckInput): Draft | null {
  // Una respuesta a medias o un "acá" dependen de algo que no está en la frase.
  if (input.asked || input.hitId) return null;
  // "Al otro lado del muro" no es pegarla de este lado, ni "20 por lado" son 20 en total.
  if (/\botro lado\b|\b(?:por|cada|ambos|los dos) lados?\b/.test(plain(input.said))) return null;
  const together = forAll(input);
  if (together !== undefined) return together;
  const pieces = piecesOf(input.doc);
  const { clauses, refused } = readPhrase(input.said, pieces);
  if (refused) return null;
  const parts = clauses.filter((clause) => !isFiller(clause)).map((clause) => read(clause, input));
  const complete = parts.every((part) => part?.commands.length === 1 && part.sure);
  if (parts.length > 0 && complete) {
    const commands = parts.flatMap((part) => part?.commands ?? []);
    // "Saca la puerta y llévala al muro de arriba" es moverla: no se borra lo que después se mueve.
    const moved = (id: string, from: number): boolean =>
      commands.slice(from).some((next) => "id" in next && next.id === id);
    if (commands.some((item, at) => item.verb === "delete" && moved(item.id, at + 1))) return null;
    return judge(commands, input).problems.length === 0 ? { kind: "clear", commands } : null;
  }
  const [part] = parts;
  if (parts.length !== 1 || !part || part.commands.length < 2) return null;
  const commands = part.commands.filter((command) => fitsAsOption(command, input));
  return commands.length > 1 ? { kind: "ask", ...part, commands } : null;
}

const PLURAL = /([aei]r?(?:me|te|se)?l[ao])s\b/g;
const AHEAD = {
  left: (at: { x: number; y: number }) => -at.x,
  right: (at: { x: number; y: number }) => at.x,
  up: (at: { x: number; y: number }) => -at.y,
  down: (at: { x: number; y: number }) => at.y,
} as const;

/**
 * "Bórralas", "córrelas 20 a la derecha", con varias elegidas: lo mismo a cada una, y solo si para
 * todas está claro. undefined: no es una frase de esas. null: que la lea la IA.
 */
function forAll(input: CheckInput): Draft | null | undefined {
  const said = plain(input.said);
  if (input.selected.length < 2 || said.search(PLURAL) < 0) return undefined;
  const single = said.replace(PLURAL, "$1");
  if (
    readPhrase(single, piecesOf(input.doc)).clauses.some((clause) => clause.mentions.length > 0)
  ) {
    return undefined;
  }
  const commands: Command[] = [];
  for (const piece of input.selected) {
    const one = draftOf({ ...input, said: single, selected: [piece] });
    if (one?.kind !== "clear") return null;
    commands.push(...one.commands);
  }
  // Primero la que va adelante: si no, la de atrás choca con ella antes de que se corra.
  const [first] = commands;
  if (first?.verb === "move_by" && commands.length === input.selected.length) {
    const ahead = AHEAD[first.direction];
    const places = new Map(
      piecesOf(input.doc).map((piece) => [
        piece.id,
        onScreen({ x: 0, y: 0 }, piece.at, input.view),
      ]),
    );
    const far = (command: Command): number => {
      const at = "id" in command ? places.get(command.id) : undefined;
      return at ? ahead(at) : 0;
    };
    commands.sort((a, b) => far(b) - far(a));
  }
  return { kind: "clear", commands };
}

interface Part {
  commands: Command[];
  /** Qué preguntar si hay más de una. */
  text: string;
  sure: boolean;
}
/** Lo que se le hace a una pieza: varias órdenes si a la frase le falta un dato. */
type Plan = Omit<Part, "sure"> | null;

const isFiller = ({ extra, mentions, quantities, sides, text, words }: Clause): boolean =>
  extra.length + mentions.length + quantities.length + sides.size === 0 &&
  !words.some(isVerb) &&
  !/[a-z]{3,}l[aeo]s?\b/.test(text);

function read(clause: Clause, input: CheckInput): Part | null {
  const { text, quantities, extra } = clause;
  const vague = /\b(?:poco|poquito|poquitito|tantito)\b/.test(text);
  if (quantities.length > 1 || (vague && quantities.length > 0)) return null;
  if (/\b(?:mas|menos) de #|\bo #/.test(text)) return null;
  // "Córrelas": habla de varias.
  if (clause.words.some((word) => /[aei]r?(?:me|te|se)?l[ao]s$/.test(word))) return null;
  const sure = extra.length === 0 && clause.order !== null;
  if (/\b(?:cielo|techo)\b/.test(text)) return withSure(ceiling(clause, input), sure);

  const targets = targetsOf(clause, input);
  if (targets.length === 0) return null;
  const plans = targets.map((piece) => plan(clause, piece, input));
  if (plans.length === 1) return withSure(plans[0] ?? null, sure);
  // Falta saber cuál pieza: lo demás tiene que estar completo.
  if (plans.some((item) => item?.commands.length !== 1)) return null;
  return { text: "¿Cuál de ellas?", commands: plans.flatMap((item) => item?.commands ?? []), sure };
}
const withSure = (plan: Plan, sure: boolean): Part | null => plan && { ...plan, sure };

/** Piezas sobre las que puede ser la frase. Más de una: hay que elegir. */
function targetsOf(clause: Clause, input: CheckInput): Piece[] {
  if (clause.unknownObject) return [];
  const objects = clause.mentions.filter((item) => item.role === "object");
  if (objects.length === 0) {
    if (pointsElsewhere(clause.text)) return [];
    const [only, another] = input.selected;
    const piece = piecesOf(input.doc).find((item) => item.id === only?.id);
    return piece && !another ? [piece] : [];
  }
  const [object, another] = objects as [Mention, ...Mention[]];
  if (another || object.any || object.plural) return [];
  if (object.other && input.selected.length !== 1) return [];
  // "Pon la ventana de 80" puede ser una que todavía no está.
  if (/\b(?:pon|ponga|poner|coloca|coloque|colocar)\b/.test(clause.text)) return [];
  const found = narrow(object, input).filter((piece) => LIMIT[piece.type] !== undefined);
  // "La puerta nueva", y el plano no dice que lo sea: puede ser otra.
  if (object.state && found.some((piece) => piece.state !== object.state)) return [];
  return found.length <= MAX_OPTIONS ? found : outermost(found, input);
}

/** De muchas iguales, la de más a cada lado: son las que se pueden nombrar sin confundirse. */
function outermost(pieces: readonly Piece[], { view }: CheckInput): Piece[] {
  const at = (piece: Piece) => onScreen({ x: 0, y: 0 }, piece.at, view);
  const far = [
    (piece: Piece) => -at(piece).x,
    (piece: Piece) => at(piece).x,
    (piece: Piece) => -at(piece).y,
    (piece: Piece) => at(piece).y,
  ];
  return [
    ...new Set(far.flatMap((side) => [...pieces].sort((a, b) => side(b) - side(a))[0] ?? [])),
  ];
}

// ---------- Qué hacer con la pieza ----------

/** Estos cambios tienen matices que se leen mejor con la IA. */
const NOT_HERE =
  /\b(?:cambi|reempla|sustitu|aline|centr|cort[ae]|redond|repart|distribu|marc|marqu|alej|separ|despeg|volte|lleg)[a-z]*/;
const KNOCK_DOWN = /\b(?:bot|demol|demuel|derrib|tumb)[a-z]*/;
const RESIZE =
  /\b(?:agrand|achic|achiqu|ensanch|angost|alarg|alargu|acort|estir|encog|encoj)[a-z]*|\bmas (?:anch|angost|larg|cort|alt|baj|grande|chic|grues|delgad)[a-z]*/;
/** "Hazla de 80", "que quede de 1,20", "déjala en un metro". */
const MEASURE =
  /\b(?:(?:haz|haga|hacer|dej[ae])l[ao]?|dej[ae]|quede|sea|mida|tenga) (?:[a-z]+ ){0,4}?(?:de|en|a) (?:unos |unas |como )*#/;
const TO_WALL =
  /\b(?:acerc|acerqu|arrim|peg|pegu|junt|tir|llev|dej|corr|muev|qued)[a-z]*|\bcontra\b/;

function plan(clause: Clause, piece: Piece, input: CheckInput): Plan {
  const { text, quantities, sides, mentions } = clause;
  if (NOT_HERE.test(text)) return null;
  const references = mentions.filter((item) => item.role === "reference");
  if (KNOCK_DOWN.test(text) || DELETE.test(text) || TAKE_OUT.test(text)) {
    // Borrar es lo que más cuesta notar: "saca el refri un poco" o "borrar la puerta" los lee la IA.
    if (clause.order !== "imperative" || !clause.onlyNames) return null;
    // "Borra…" a secas quedó a medias, aunque haya algo elegido.
    if (mentions.length === 0 && !/l[ao]\b/.test(text)) return null;
    if (quantities.length + sides.size + references.length > 0) return null;
    return remove(text, piece);
  }
  if (TURN.test(text)) return references.length === 0 ? rotate(clause, piece, input) : null;
  if (references.length > 0) {
    return references.length === 1 && TO_WALL.test(text)
      ? toWall(clause, references[0] as Mention, piece, input)
      : null;
  }
  const dimensions = saidDimensions(text).filter((dimension) => {
    // "Baja" habla del alto solo en una cenefa.
    if (dimension === "drop") return piece.type === "soffit";
    return LIMIT[piece.type]?.[dimension] !== undefined;
  });
  const measured = MEASURE.test(text) && sides.size === 0 && !leavesAway(text);
  if (dimensions.length > 0 || RESIZE.test(text) || measured) {
    return resize(clause, piece, [...new Set(dimensions)], input);
  }
  return move(clause, piece, input);
}

function remove(text: string, piece: Piece): Plan {
  if (!KNOCK_DOWN.test(text)) return one({ verb: "delete", id: piece.id });
  // "Botar" algo que ya está es demolerlo (glosario de CONTEXT.md). Lo demás no se sabe.
  return piece.state === "existing"
    ? one({ verb: "set_state", id: piece.id, state: "demolish" })
    : null;
}
const one = (command: Command): Plan => ({ text: "", commands: [command] });

const STEPS_MM = [100, 200, 500] as const;
const SIDES = ["left", "right", "up", "down"] as const;

function move(clause: Clause, piece: Piece, input: CheckInput): Plan {
  const { text, sides, quantities } = clause;
  if (/\bmenos\b/.test(text) || quantities[0]?.unit === "deg") return null;
  // "Baja la puerta a 2,20" dice dónde queda, no cuánto correrla.
  if (/\ba (?:unos |unas |como )*#/.test(text)) return null;
  // "La ventana de 80 a la izquierda": 80 puede ser su ancho.
  if (isSized(clause)) return null;
  // "Pégala a la derecha" es contra lo que haya a ese lado, no correrla un poco.
  if (/\b(?:peg|pegu|arrim|junt|acerc|acerqu|dej)[a-z]*/.test(text)) return null;
  if (sides.size === 0 && !/\b(?:corr|muev|mov|desplaz|desplac|tir|empuj)[a-z]*/.test(text)) {
    return null;
  }
  const { doc, view } = input;
  const name = describePiece(piece.id, doc, view);
  const lengths = lengthsOf(quantities[0], null, input);
  const [side, another] = sides;
  if (another) return null;
  if (side && (side === "up" || side === "down") && mayMeanHeight(piece, text, input)) return null;
  const put = (direction: Direction, mm: number): Command => ({
    verb: "move_by",
    id: piece.id,
    direction,
    mm,
  });
  if (side) {
    return lengths.length > 0
      ? { text: UNCLEAR, commands: lengths.map((mm) => put(side, mm)) }
      : {
          text: `¿Cuánto corro ${name} ${TOWARD[side]}?`,
          commands: STEPS_MM.map((mm) => put(side, mm)),
        };
  }
  const [mm, other] = lengths;
  if (mm === undefined || other !== undefined) return null;
  return {
    text: `¿Hacia qué lado corro ${name} ${humanMm(mm)}?`,
    commands: SIDES.map((direction) => put(direction, mm)),
  };
}

const UNCLEAR = "No me quedó clara la medida. ¿Cuál es?";

/** Una sola: está claro. Varias: la unidad es dudosa. Ninguna: no dijo cuánto. */
function lengthsOf(quantity: Quantity | undefined, typical: Range | null, input: CheckInput) {
  if (!quantity || quantity.unit === "deg") return [];
  const taught = input.taught ?? taughtUnit(input.lessons);
  const mm = toMm(quantity, { typical, taught });
  return mm === null ? readingsMm(quantity, typical) : [mm];
}

function toWall(clause: Clause, mention: Mention, piece: Piece, input: CheckInput): Plan {
  if (piece.type === "wall" || clause.sides.size > 0 || mention.any || mention.plural) return null;
  if (/\b(?:hacia|para|pa)\b/.test(clause.text)) return null;
  const { doc, view } = input;
  const named = narrow(mention, input, { except: piece.id, from: piece });
  if (named.length === 0 || named.some((item) => item.type !== "wall")) return null;
  const faced = SIDES.flatMap((side) => wallOn(side, piece, named, doc, view) ?? []);
  const walls = named.length === 1 ? named : faced;
  const put = (wall_id: string, gap?: number): Command => ({
    verb: "snap_to",
    id: piece.id,
    target: { kind: "wall", wall_id },
    ...(gap === undefined ? {} : { gap }),
  });
  const [quantity] = clause.quantities;
  const text = `¿Contra cuál muro dejo ${describePiece(piece.id, doc, view)}?`;
  if (!quantity) return { text, commands: walls.map((wall) => put(wall.id)) };
  // "A 20 del muro" es la separación; "acércala 20 al muro" es otra cosa.
  if (!/\ba (?:unos |unas |como )*# (?:de|del)\b/.test(clause.text)) return null;
  const gaps = lengthsOf(quantity, null, input);
  const [wall, another] = walls;
  if (wall && !another) return { text: UNCLEAR, commands: gaps.map((gap) => put(wall.id, gap)) };
  return gaps.length === 1 ? { text, commands: walls.map((item) => put(item.id, gaps[0])) } : null;
}

function rotate({ text, quantities, sides }: Clause, piece: Piece, input: CheckInput): Plan {
  if (piece.type !== "equipment" || sides.has("up") || sides.has("down") || sides.size > 1) {
    return null;
  }
  const put = (by_deg: number): Command => ({ verb: "rotate", id: piece.id, by_deg });
  const name = describePiece(piece.id, input.doc, input.view);
  const [quantity] = quantities;
  if (quantity && ((quantity.unit ?? "deg") !== "deg" || quantity.decimals)) return null;
  const degrees =
    quantity?.value ??
    (/\bmedia vuelta\b/.test(text) ? 180 : /\bcuarto de vuelta\b/.test(text) ? 90 : null);
  const sign = sides.has("left") ? -1 : 1;
  if (degrees === null) {
    const turns = sides.size > 0 ? [45 * sign, 90 * sign, 180] : [90, -90, 180];
    return { text: `¿Cuánto giro ${name}?`, commands: turns.map(put) };
  }
  if (degrees <= 0 || degrees > 360) return null;
  if (sides.size === 0 && degrees % 90 !== 0) {
    return { text: `¿Hacia qué lado giro ${name}?`, commands: [put(-degrees), put(degrees)] };
  }
  return one(put(degrees % 360 === 180 ? degrees : degrees * sign));
}

function resize(clause: Clause, piece: Piece, said: readonly Dimension[], input: CheckInput): Plan {
  const { text, quantities, sides } = clause;
  const dimensions = said.length > 0 ? said : USUAL[piece.type];
  if (!dimensions) return null;
  const name = describePiece(piece.id, input.doc, input.view);
  const options = dimensions.map((dimension) => {
    const now = currentSize(input.doc, piece.id, dimension);
    const range = LIMIT[piece.type]?.[dimension];
    const change = changeOf(text, dimension);
    const keep = keepOf(dimension, clause, SMALLER.test(text) || change === "minus");
    if (!range || keep === null) return [];
    if (change !== "final" && (now === null || isSized(clause))) return [];
    const base = now ?? 0;
    const final = (mm: number): number =>
      change === "plus" ? base + mm : change === "minus" ? base - mm : mm;
    const typical = change === "final" ? typicalSize(piece.type, dimension) : null;
    const either = twoWays(text, piece.type, dimension, base, input, clause);
    const put = (mm: number): Command => ({
      verb: "resize",
      id: piece.id,
      dimension,
      mm,
      ...keep,
    });
    if (either.length > 0) return either.map(put);
    if (isHeight(text, dimension, lengthsOf(quantities[0], null, input))) return [];
    // Sin medida solo se puede ofrecer si dijo "más" o "menos" de algo que se sabe cuánto mide.
    const steps =
      quantities.length > 0
        ? usualOnly(lengthsOf(quantities[0], typical, input), final, piece.type, dimension)
        : change === "final"
          ? []
          : [...STEPS_MM];
    return steps
      .map(final)
      .filter((mm) => mm >= range.min && mm <= range.max && !goesAgainst(text, dimension, now, mm))
      .filter(
        (mm) =>
          said.length > 0 || change !== "final" || (isUsual(mm, typical) && mm * 3 >= (now ?? 0)),
      )
      .map(put);
  });
  if (dimensions.length === 1) {
    const how = quantities.length > 0 ? UNCLEAR : `¿De qué medida dejo ${name}?`;
    return { text: how, commands: options.flat() };
  }
  const possible = options.flat();
  if (said.length === 0 && possible.length === 1) return one(possible[0] as Command);
  // Falta saber cuál medida. Un lado ("más ancha a la derecha") ya la habría dicho.
  if (said.length > 0 || sides.size > 0 || options.some((item) => item.length !== 1)) return null;
  return { text: `¿Qué medida ${of(name)} cambio?`, commands: options.flat() };
}
const isUsual = (mm: number, typical: Range | null): boolean =>
  typical === null || (mm >= typical.min && mm <= typical.max);
/** Medidas de las que se habla cuando no se dice cuál. En una puerta o ventana es el ancho. */
const USUAL: Partial<Record<Piece["type"], readonly Dimension[]>> = {
  opening: ["width"],
  equipment: ["width", "depth"],
  wall: ["thickness", "length"],
};

/** "Más ancha hacia la derecha": la izquierda se queda quieta. null: no se entiende el lado. */
function keepOf(
  dimension: Dimension,
  { sides }: Clause,
  smaller: boolean,
): { keep?: Direction } | null {
  if (sides.size === 0 || !["width", "depth", "length"].includes(dimension)) return {};
  const [side, another] = sides;
  // "Achícala a la derecha" puede ser por ese lado o hacia ese lado.
  if (!side || another || smaller) return null;
  return { keep: OPPOSITE[side] };
}

/** Lo único que se le hace a un cielo sin IA es dejarlo a una altura. */
const CEILING =
  /^(?!.*\b(?:bot|borr|elimin|quit|sac|saqu|demol|demuel|derrib|tumb|corr|muev|gir|peg|agrand|achic|achiqu)).*#/;

function ceiling({ text, quantities, mentions, sides }: Clause, input: CheckInput): Plan {
  // "Más alto hacia la derecha" es un cielo inclinado.
  if (sides.has("left") || sides.has("right") || changeOf(text) !== "final") return null;
  // "Bota el cielo de 7 metros" no es dejarlo a 7 metros.
  if (!CEILING.test(text)) return null;
  const heights = lengthsOf(quantities[0], typicalSize("space", "height"), input);
  const all = piecesOf(input.doc).filter((piece) => piece.type === "space");
  const named = mentions
    .flatMap((item) => item.candidates)
    .filter((piece) => piece.type === "space");
  const chosen = all.filter(
    ({ id }) =>
      input.selected.some((item) => item.id === id) ||
      input.selected.some((item) => input.doc.ceilings[item.id]?.space_id === id),
  );
  const spaces = named.length > 0 ? named : chosen.length > 0 ? chosen : all;
  const commands = spaces.flatMap((space) =>
    heights.map((h): Command => ({ verb: "set_ceiling", space_id: space.id, h })),
  );
  // Sin decir de cuál, también puede ser de todos.
  if (spaces === all && all.length > 1) {
    commands.push(...heights.map((h): Command => ({ verb: "set_ceiling", h })));
  }
  if (commands.length === 0 || commands.length > MAX_OPTIONS) return null;
  return { text: heights.length > 1 ? UNCLEAR : "¿El cielo de qué recinto?", commands };
}
