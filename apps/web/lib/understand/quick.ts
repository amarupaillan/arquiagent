import type { Command, CommandOption, PlanDoc, View } from "@arquiagent/plan-contract";

import { labelOf } from "./labels.ts";
import { type LengthUnit, type Quantity, readingsMm, tokenize, toMm } from "./quantities.ts";
import { type Dimension, type Range, typicalSize } from "./sizes.ts";
import { nameTokens, piecesOf } from "./pieces.ts";
import { tellsPast } from "./phrase.ts";
import type { Selected } from "./types.ts";

/**
 * Órdenes que se entienden sin IA: una pieza seleccionada y una frase completa y conocida. La frase
 * se compara ENTERA con una forma fija; si sobra una sola palabra, la respuesta es "unsure" y decide
 * la IA. Si lo único que no está claro es la unidad, se pregunta aquí mismo, con una opción por cada
 * una. Vale más preguntar de más que mover mal.
 */
export interface QuickContext {
  selected: readonly Selected[];
  doc: PlanDoc;
  view: View;
  /** Qué está esperando respuesta en la pantalla. Un "sí" solo acepta una propuesta. */
  awaiting: "proposal" | "question" | null;
  /** Unidad que él enseñó para los números sin unidad. */
  taught?: LengthUnit | null;
}

export type Quick =
  | { kind: "command"; command: Command }
  | { kind: "control"; action: "accept" | "undo" }
  | { kind: "question"; text: string; options: CommandOption[] }
  | { kind: "unsure" };

const UNSURE: Quick = { kind: "unsure" };
/** Un corrimiento más largo que esto es casi seguro una unidad mal leída. */
const MAX_MOVE_MM = 20_000;

const DIRECTIONS = {
  derecha: "right",
  izquierda: "left",
  arriba: "up",
  abajo: "down",
} as const;
type DirectionWord = keyof typeof DIRECTIONS;

// `#` es la única medida de la frase.
const TO =
  /^(?:(?:(?:corr[ea]|muev[ea]|desplac?[ea]|desplaza)(?:l[ao])?|tir[ae]l[ao]) )?# (?:mas )?(?:(?:(?:a|hacia|para) la |hacia |para )?(derecha|izquierda|arriba|abajo))$/;
const TO_BEFORE =
  /^(?:(?:(?:corr[ea]|muev[ea]|desplac?[ea]|desplaza)(?:l[ao])?|tir[ae]l[ao]) )?(?:mas )?(?:(?:a|hacia|para) la |hacia |para )?(derecha|izquierda|arriba|abajo) #$/;
const RAISE = /^(sub|baj)[ea](?:l[ao])? #(?: mas)?$/;
const SIZE =
  /^(?:(?:dej[ea]|haz|haga|pon|ponga)l[ao] )?(?:(?:de|con) |que (?:tenga|mida) )?# de (ancho|fondo|profundidad|alto|altura|largo|espesor|grosor|antepecho)$/;
const TURN = /^(?:gir|rot)[ea](?:l[ao])? (?:en )?#(?: (?:a|hacia) la (derecha|izquierda))?$/;
const ERASE = /^(?:borr|elimin)[ea](?:l[ao]| est[aeo])$/;
const KNOCK_DOWN = /^bot[ea](?:l[ao]| est[aeo])$/;
/** "Bota esta pared", con un muro elegido, es "bota esta". */
const THIS_WALL = /^((?:bot|borr|elimin)[ea] est[ea]) (?:muro|pared|muralla|tabique)$/;
const UNDO = /^(?:deshaz|deshaga|deshacer|deshazlo|deshagalo)(?: lo ultimo)?$/;
const YES = /^(?:si|ok|dale|perfecto|(?:asi )?esta bien)(?: (?:asi )?esta bien)?$/;

type SizeWord =
  | "ancho"
  | "fondo"
  | "profundidad"
  | "alto"
  | "altura"
  | "largo"
  | "espesor"
  | "grosor"
  | "antepecho";

/** Qué medida es cada palabra en cada pieza. */
const SIZES: Partial<Record<Selected["type"], Partial<Record<SizeWord, Dimension>>>> = {
  equipment: {
    ancho: "width",
    fondo: "depth",
    profundidad: "depth",
    alto: "height",
    altura: "height",
  },
  opening: { ancho: "width", antepecho: "sill" },
  wall: { espesor: "thickness", grosor: "thickness", largo: "length" },
};
const LIMIT_MM: Readonly<Record<string, { min: number; max: number }>> = {
  width: { min: 50, max: 6000 },
  depth: { min: 50, max: 5000 },
  height: { min: 50, max: 10_000 },
  thickness: { min: 10, max: 1000 },
  length: { min: 50, max: 50_000 },
  sill: { min: 1, max: 5000 },
};

const MOVABLE: ReadonlySet<Selected["type"]> = new Set([
  "wall",
  "opening",
  "equipment",
  "soffit",
  "element",
]);

export function quickCommand(said: string, context: QuickContext): Quick {
  const parsed = shapeOf(said);
  // "Borré la puerta" cuenta algo; sin la tilde sería una orden.
  if (!parsed || tellsPast(said)) return UNSURE;
  const { shape, quantity } = parsed;

  if (quantity === null) {
    if (UNDO.test(shape)) return { kind: "control", action: "undo" };
    if (YES.test(shape) && context.awaiting === "proposal") {
      return { kind: "control", action: "accept" };
    }
  }

  const [only, another] = context.selected;
  if (only?.type === "wall" && !another && THIS_WALL.test(shape)) {
    return order(shape.replace(THIS_WALL, "$1"), quantity, only, context);
  }
  const named = byName(shape, quantity, context);
  if (named === "unclear") return UNSURE;
  return named
    ? order(named.shape, quantity, named.piece, context)
    : order(
        shape,
        quantity,
        context.selected.length === 1 ? context.selected[0] : undefined,
        context,
      );
}

/** Un sí claro: con algo en azul, lo acepta. */
export function saysYes(said: string): boolean {
  const parsed = shapeOf(said);
  return parsed !== null && parsed.quantity === null && YES.test(parsed.shape);
}

/** Dijo solo "deshaz" o algo igual. */
export function saysUndo(said: string): boolean {
  const parsed = shapeOf(said);
  return parsed !== null && parsed.quantity === null && UNDO.test(parsed.shape);
}

function order(
  shape: string,
  quantity: Quantity | null,
  piece: Selected | undefined,
  context: QuickContext,
): Quick {
  if (!piece || !existsIn(context.doc, piece)) return UNSURE;
  if (!quantity) {
    const command = withoutQuantity(shape, piece, context.doc);
    return command ? { kind: "command", command } : UNSURE;
  }
  const turn = TURN.exec(shape);
  if (turn) {
    const command = rotate(quantity, turn[1], piece);
    return command ? { kind: "command", command } : UNSURE;
  }
  const wanted = resize(shape, piece) ?? move(shape, piece, context);
  if (!wanted) return UNSURE;
  const fits = (mm: number): boolean => mm >= wanted.min && mm <= wanted.max;
  const mm = toMm(quantity, { typical: wanted.typical, taught: context.taught ?? null });
  if (mm !== null) return fits(mm) ? { kind: "command", command: wanted.at(mm) } : UNSURE;
  return askUnit(readingsMm(quantity, wanted.typical).filter(fits).map(wanted.at), context);
}

/**
 * "Pon el mesón de 90" puede ser uno nuevo, y "baja la repisa 10" suele ser su altura y no hacia abajo
 * en la pantalla: con esos verbos decide la IA.
 */
const ON_NAMED =
  /^(?:corr[ea]|muev[ea]|desplac?[ea]|desplaza|tir[ae]|dej[ea]|gir[ea]|rot[ea]|borr[ea]|elimin[ea]|bot[ea])$/;

/**
 * "Corre el refrigerador 20 a la izquierda" es "córrelo 20 a la izquierda" sobre esa pieza, siempre
 * que haya una sola con ese nombre. Se saca el nombre y lo que queda tiene que calzar ENTERO con una
 * forma fija, así que "el refrigerador chico" o "la puerta de la derecha" siguen yendo a la IA.
 * null: no nombra ninguna. "unclear": nombra una y no se sabe cuál, aunque haya otra elegida.
 */
function byName(
  shape: string,
  quantity: Quantity | null,
  { doc, selected }: QuickContext,
): { shape: string; piece: Selected } | "unclear" | null {
  const words = shape.split(" ");
  const pieces = piecesOf(doc).map((piece) => ({ ...piece, tokens: nameTokens(piece.name) }));
  for (let at = 1; at < words.length; at += 1) {
    const head = nameTokens(words[at] as string)[0];
    if (head === undefined) continue;
    let found = pieces.filter((piece) => piece.tokens[0] === head);
    if (found.length === 0) {
      if (pieces.some((piece) => piece.tokens.includes(head))) return "unclear";
      continue;
    }
    if (!/^(?:el|la)$/.test(words[at - 1] as string) || !ON_NAMED.test(words[0] as string)) {
      return "unclear";
    }
    let end = at + 1;
    for (;;) {
      const next = words[end] === "de" ? end + 1 : end;
      const more = words[next] === undefined ? undefined : nameTokens(words[next])[0];
      const fewer = found.filter((piece) => more && piece.tokens.slice(1).includes(more));
      if (fewer.length === 0) break;
      found = fewer;
      end = next + 1;
    }
    // "La puerta derecha 50": derecha dice cuál es, no hacia dónde.
    if (/^(?:derecha|izquierda)$/.test(words[end] ?? "")) return "unclear";
    // "El mesón 700 a la derecha", si se llama "Mesón 700": el número es su nombre, no la medida.
    if (quantity && found.some((piece) => hasNumber(piece.name, quantity.value))) return "unclear";
    // Con dos puertas, "la puerta" es la que tiene elegida.
    if (found.length > 1 && selected.length === 1) {
      found = found.filter((piece) => piece.id === selected[0]?.id);
    }
    const [piece, another] = found;
    if (!piece || another || !MOVABLE.has(piece.type)) return "unclear";
    const rest = [...words.slice(1, at - 1), ...words.slice(end)];
    return {
      shape: [`${words[0]}lo`, ...rest].join(" "),
      piece: { id: piece.id, type: piece.type },
    };
  }
  return null;
}

const hasNumber = (name: string, value: number): boolean =>
  tokenize(name).some((token) => token.kind === "quantity" && token.value === value);

/** La misma orden con cada unidad posible. Con una sola no hay nada que elegir. */
function askUnit(commands: Command[], { doc, view }: QuickContext): Quick {
  if (commands.length < 2) return UNSURE;
  return {
    kind: "question",
    text: UNIT_QUESTION,
    options: commands.map((command) => ({ label: labelOf(command, doc, view), command })),
  };
}
export const UNIT_QUESTION = "No me quedó clara la medida. ¿Cuál es?";

/** La frase con `#` en lugar de su medida. null: tiene signos raros o más de una medida. */
function shapeOf(said: string): { shape: string; quantity: Quantity | null } | null {
  const tokens = tokenize(said);
  const last = tokens.at(-1);
  if (last?.kind === "word" && (last.text === "." || last.text === "!")) tokens.pop();
  const words: string[] = [];
  let quantity: Quantity | null = null;
  for (const token of tokens) {
    if (token.kind === "quantity") {
      if (quantity) return null;
      quantity = token;
      words.push("#");
    } else if (token.text === "," || token.text === "¡") {
      continue;
    } else if (/^[a-z]+$/.test(token.text)) {
      words.push(token.text);
    } else {
      return null;
    }
  }
  const shape = words.join(" ").replace(/ (?:por favor|porfavor|porfa)$/, "");
  return shape === "" ? null : { shape, quantity };
}

/** Orden a la que solo le falta saber cuántos milímetros son. */
interface Wanted extends Range {
  typical: Range | null;
  at: (mm: number) => Command;
}

function move(shape: string, piece: Selected, context: QuickContext): Wanted | null {
  const raise = RAISE.exec(shape);
  const to = TO.exec(shape) ?? TO_BEFORE.exec(shape);
  if ((!raise && !to) || !MOVABLE.has(piece.type)) return null;
  const direction = raise
    ? raise[1] === "sub"
      ? ("up" as const)
      : ("down" as const)
    : DIRECTIONS[to?.[1] as DirectionWord];
  if ((direction === "up" || direction === "down") && mayMeanHeight(piece, context)) return null;
  return {
    min: 1,
    max: MAX_MOVE_MM,
    typical: null,
    at: (mm) => ({ verb: "move_by", id: piece.id, direction, mm }),
  };
}

function resize(shape: string, piece: Selected): Wanted | null {
  const word = SIZE.exec(shape)?.[1] as SizeWord | undefined;
  const dimension = word && SIZES[piece.type]?.[word];
  const limit = dimension && LIMIT_MM[dimension];
  if (!limit) return null;
  return {
    ...limit,
    typical: typicalSize(piece.type, dimension),
    at: (mm) => ({ verb: "resize", id: piece.id, dimension, mm }),
  };
}

/** "Súbela": en el plano es hacia arriba de la pantalla, salvo que la pieza tenga una altura propia. */
function mayMeanHeight(piece: Selected, { doc, view }: QuickContext): boolean {
  if (view.kind === "scene") return true;
  if (piece.type === "wall") return false;
  if (piece.type !== "equipment") return true;
  const item = doc.equipment[piece.id];
  return item?.mount === "wall" || item?.mount === "ceiling" || (item?.base_z ?? 0) > 0;
}

function rotate(quantity: Quantity, side: string | undefined, piece: Selected): Command | null {
  if (piece.type !== "equipment") return null;
  const { value, unit, decimals, doubtful } = quantity;
  if ((unit !== null && unit !== "deg") || decimals || doubtful) return null;
  if (value <= 0 || value > 360) return null;
  // Un ángulo que no es recto cambia según el lado, y no lo dijo.
  if (side === undefined && value % 90 !== 0) return null;
  // Positivo es en el sentido del reloj, visto desde arriba: "a la derecha".
  return { verb: "rotate", id: piece.id, by_deg: side === "izquierda" ? -value : value };
}

function withoutQuantity(shape: string, piece: Selected, doc: PlanDoc): Command | null {
  if (ERASE.test(shape)) return { verb: "delete", id: piece.id };
  // "Bótalo" en algo que ya está es demolerlo (glosario de CONTEXT.md), no borrarlo del plano.
  if (KNOCK_DOWN.test(shape) && stateOf(piece, doc) === "existing") {
    return { verb: "set_state", id: piece.id, state: "demolish" };
  }
  return null;
}

function stateOf(piece: Selected, doc: PlanDoc): string | undefined {
  return piecesOf(doc).find((item) => item.id === piece.id && item.type === piece.type)?.state;
}

const COLLECTION = {
  wall: "walls",
  opening: "openings",
  soffit: "soffits",
  equipment: "equipment",
  element: "elements",
  ceiling: "ceilings",
  space: "spaces",
  note: "notes",
} as const;

/** La pieza existe y es del tipo que dice la pantalla. */
export function existsIn(doc: PlanDoc, piece: Pick<Selected, "id" | "type">): boolean {
  return Object.hasOwn(doc[COLLECTION[piece.type]], piece.id);
}
