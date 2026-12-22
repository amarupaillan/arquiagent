import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";

import { type Quantity, tokenize, toMm } from "./quantities.ts";
import type { Selected } from "./types.ts";

/**
 * Órdenes que se entienden sin IA: una pieza seleccionada y una frase completa y conocida. La frase
 * se compara ENTERA con una forma fija; si sobra una sola palabra, o la unidad no está clara, la
 * respuesta es "unsure" y decide la IA. Vale más preguntar de más que mover mal.
 */
export interface QuickContext {
  selected: readonly Selected[];
  doc: PlanDoc;
  view: View;
  /** Qué está esperando respuesta en la pantalla. Un "sí" solo acepta una propuesta. */
  awaiting: "proposal" | "question" | null;
}

export type Quick =
  | { kind: "command"; command: Command }
  | { kind: "control"; action: "accept" | "undo" }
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
const KNOCK_DOWN = /^bot[ea]lo$/;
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
type Dimension = Extract<Command, { verb: "resize" }>["dimension"];

/** Qué medida es cada palabra en cada pieza, y hasta dónde es creíble un número sin unidad. */
const SIZES: Partial<
  Record<Selected["type"], Partial<Record<SizeWord, { dimension: Dimension; maxBare: number }>>>
> = {
  equipment: {
    ancho: { dimension: "width", maxBare: 3000 },
    fondo: { dimension: "depth", maxBare: 1500 },
    profundidad: { dimension: "depth", maxBare: 1500 },
    alto: { dimension: "height", maxBare: 3000 },
    altura: { dimension: "height", maxBare: 3000 },
  },
  opening: {
    ancho: { dimension: "width", maxBare: 3000 },
    antepecho: { dimension: "sill", maxBare: 2500 },
  },
  wall: {
    espesor: { dimension: "thickness", maxBare: 500 },
    grosor: { dimension: "thickness", maxBare: 500 },
    largo: { dimension: "length", maxBare: 3000 },
  },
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
  if (!parsed) return UNSURE;
  const { shape, quantity } = parsed;

  if (quantity === null) {
    if (UNDO.test(shape)) return { kind: "control", action: "undo" };
    if (YES.test(shape) && context.awaiting === "proposal") {
      return { kind: "control", action: "accept" };
    }
  }

  const piece = context.selected.length === 1 ? context.selected[0] : undefined;
  if (!piece || !existsIn(context.doc, piece)) return UNSURE;
  const command = quantity
    ? withQuantity(shape, quantity, piece, context)
    : withoutQuantity(shape, piece, context.doc);
  return command ? { kind: "command", command } : UNSURE;
}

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

function withQuantity(
  shape: string,
  quantity: Quantity,
  piece: Selected,
  context: QuickContext,
): Command | null {
  const turn = TURN.exec(shape);
  if (turn) return rotate(quantity, turn[1], piece);

  const size = SIZE.exec(shape);
  if (size) return resize(quantity, size[1] as SizeWord, piece);

  const raise = RAISE.exec(shape);
  const to = TO.exec(shape) ?? TO_BEFORE.exec(shape);
  if (!raise && !to) return null;
  const direction = raise
    ? raise[1] === "sub"
      ? ("up" as const)
      : ("down" as const)
    : DIRECTIONS[to?.[1] as DirectionWord];
  if (!MOVABLE.has(piece.type)) return null;
  if ((direction === "up" || direction === "down") && mayMeanHeight(piece, context)) return null;
  const mm = toMm(quantity);
  if (mm === null || mm <= 0 || mm > MAX_MOVE_MM) return null;
  return { verb: "move_by", id: piece.id, direction, mm };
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

function resize(quantity: Quantity, word: SizeWord, piece: Selected): Command | null {
  const size = SIZES[piece.type]?.[word];
  const mm = toMm(quantity);
  if (!size || mm === null) return null;
  if (quantity.unit === null && mm > size.maxBare) return null;
  const limit = LIMIT_MM[size.dimension];
  if (!limit || mm < limit.min || mm > limit.max) return null;
  return { verb: "resize", id: piece.id, dimension: size.dimension, mm };
}

function withoutQuantity(shape: string, piece: Selected, doc: PlanDoc): Command | null {
  if (ERASE.test(shape)) return { verb: "delete", id: piece.id };
  // "Bótalo" en un muro que ya está es demolerlo (glosario de CONTEXT.md), no borrarlo del plano.
  if (KNOCK_DOWN.test(shape) && doc.walls[piece.id]?.kind === "existing") {
    return { verb: "set_state", id: piece.id, state: "demolish" };
  }
  return null;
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
