import type { Direction, PlanDoc } from "@arquiagent/plan-contract";

import { mentioned, piecesOf } from "../understand/pieces.ts";
import { type AddInput, addPiece, FILLER, type Said, wanted } from "./add.ts";
import { plain } from "./kinds.ts";
import { readSize } from "./measures.ts";
import type { Place } from "./spots.ts";

export type { Said } from "./add.ts";

/**
 * "Pon un horno Unox contra el muro de la derecha", sin IA. Solo contesta si entiende la frase
 * entera: lo demás sigue su camino de siempre.
 */
export interface SayInput extends AddInput {
  said: string;
}

export type Where =
  | Exclude<Place, { kind: "wall" | "beside" | "over" }>
  | { kind: "this_wall" }
  | { kind: "beside"; side: "left" | "right" | null; name: string }
  | { kind: "over"; name: string };

/** "Un" o "otro": lo que falta en el plano. "Pon la campana…" mueve la que ya está. */
export const ASKS =
  /^(?:por favor )?(?:ahora |y )?(?:pon|ponme|ponga|pongame|pongamos|poner|agrega|agregame|agregue|agreguemos|agregar|coloca|colocame|coloque|colocar|mete|anade|suma|quiero|necesito|dibuja|dibujame)(?: (?:poner|agregar|colocar))? (?:un|una|otro|otra) (.+?)(?: por favor)?$/;
const WALL = "(?:muro|pared|muralla|tabique)";
const AGAINST = "(?:en|contra|pegad[oa] a|pegad[oa] contra|apoyad[oa] en|junto a|al)";
const sideOf = (text: string): "left" | "right" | null =>
  / a la derecha\b/.test(text) ? "right" : / a la izquierda\b/.test(text) ? "left" : null;
const PLACES: ReadonlyArray<readonly [RegExp, (match: RegExpExecArray) => Where]> = [
  [/ (?:aca|aqui|ahi)$/, () => ({ kind: "here" })],
  [
    / (?:al|en el) (?:medio|centro)(?: del? (?:la )?(?:cocina|recinto|local|plano))?$/,
    () => ({ kind: "middle" }),
  ],
  [
    new RegExp(
      ` ${AGAINST}(?: el| la|l)? ?${WALL} (?:de |del )?(?:la |el )?(derecha|derecho|izquierda|izquierdo|arriba|abajo|fondo)$`,
    ),
    (match) => ({ kind: "side", side: SIDES[match[1] ?? ""] ?? "up" }),
  ],
  [new RegExp(` ${AGAINST} es(?:t?[ea]) ${WALL}$`), () => ({ kind: "this_wall" })],
  [
    / (?:al lado|a un lado|a la derecha|a la izquierda|junto) (?:del?|al?) (?:la |el )?([a-zñ ]+)$/,
    (match) => ({ kind: "beside", side: sideOf(match[0]), name: match[1] ?? "" }),
  ],
  [
    / (?:al lado|a un lado|a la derecha|a la izquierda)(?: suyo)?$/,
    (match) => ({ kind: "beside", side: sideOf(match[0]), name: "" }),
  ],
  [
    / (?:sobre|encima del?|arriba del?) (?:la |el )?([a-zñ ]+)$/,
    (match) => ({ kind: "over", name: match[1] ?? "" }),
  ],
  [/ encima$/, () => ({ kind: "over", name: "" })],
];
const SIDES: Readonly<Record<string, Direction>> = {
  derecha: "right",
  derecho: "right",
  izquierda: "left",
  izquierdo: "left",
  arriba: "up",
  fondo: "up",
  abajo: "down",
};

/** ¿Pide poner algo nuevo? Es barato: sirve para no ir a buscar la librería en cada frase. */
export const asksProduct = (said: string): boolean => ASKS.test(plain(said));

export function sayProduct(input: SayInput): Said | null {
  const size = readSize(input.said);
  // Con un número que no es una medida, como el de un modelo, se lee tal cual.
  const spoken = inRoom(size?.text ?? plain(input.said), input);
  if (spoken === null) return null;
  const { text, space } = spoken;
  const asked = ASKS.exec(text)?.[1];
  if (asked === undefined) return null;
  const { what, where } = split(asked);
  // "Al lado de la cocina de 90": no se sabe de cuál es la medida.
  if (size?.last && (where.kind === "beside" || where.kind === "over")) return null;
  const place = placeOf(input, where);
  if (!place) return null;
  const scene = { ...input, space: space ?? input.space };
  const counts = size?.counts ?? [];
  const found = wanted([what, ...counts].join(" "), input.products, size?.dims ?? {}).filter(
    ({ product }) => counts.length === 0 || !product.generic,
  );
  if (found.length > 0) return addPiece(scene, found, place);
  if (counts.length === 0) return null;
  // Los platos y las tazas van en el nombre, que es de donde la maqueta saca la forma.
  const named = wanted(what, input.products, size?.dims ?? {}).filter(
    ({ product }) => product.generic,
  );
  return addPiece(
    scene,
    named.map((wish) => ({
      ...wish,
      product: { ...wish.product, name: [wish.product.name, ...counts].join(" ") },
    })),
    place,
  );
}

const BY_WALL = /\b(?:muro|pared|muralla|tabique)(?: del?)?(?: la| el)? [a-z]+$/;

/**
 * "En la bodega" o "el muro de abajo de la bodega": el recinto, y la frase sin él. null: hay varios que
 * se llaman así y ninguno es del que habla.
 */
export function inRoom(
  said: string,
  { doc, space: here }: SayInput,
): { text: string; space: string | undefined } | null {
  const text = `${said} `;
  for (const { id, name } of Object.values(doc.spaces)) {
    for (const joint of ["en la", "en el", "en", "de la", "del"]) {
      const words = ` ${joint} ${plain(name)} `;
      const at = text.indexOf(words);
      if (at < 0) continue;
      // "Al lado de la cocina" es el equipo: solo el muro es "de la cocina".
      if (joint.startsWith("de") && !BY_WALL.test(text.slice(0, at))) continue;
      const rest = `${text.slice(0, at)} ${text.slice(at + words.length)}`;
      const same = Object.values(doc.spaces).filter((other) => plain(other.name) === plain(name));
      const space = same.length === 1 ? id : same.find((other) => other.id === here)?.id;
      return space === undefined ? null : { text: rest.trim(), space };
    }
  }
  return { text: said, space: undefined };
}

export function split(asked: string): { what: string; where: Where } {
  for (const [pattern, read] of PLACES) {
    const match = pattern.exec(` ${asked}`);
    if (match) return { what: ` ${asked}`.slice(0, match.index).trim(), where: read(match) };
  }
  return { what: asked, where: { kind: "unsaid" } };
}

/** null: habla de algo que no está o que no se sabe cuál es. */
export function placeOf({ doc, selected, hit }: SayInput, where: Where): Place | null {
  // Un recinto elegido es donde está todo: no dice cuál ni al lado de qué.
  const pieces = selected.filter((id) => !doc.spaces[id]);
  const [only, ...others] = pieces;
  const chosen = others.length === 0 && only !== undefined ? only : null;
  const wall = chosen !== null && doc.walls[chosen] ? chosen : null;
  switch (where.kind) {
    case "this_wall":
      return wall === null ? null : { kind: "wall", wall_id: wall };
    case "unsaid":
      if (wall !== null) return { kind: "wall", wall_id: wall };
      // Con un punto marcado y nada elegido, el punto es el lugar.
      return hit && pieces.length === 0 ? { kind: "here" } : where;
    case "beside":
    case "over": {
      const id = pieceNamed(doc, where.name, chosen);
      if (id === null) return null;
      return where.kind === "over"
        ? { kind: "over", id }
        : { kind: "beside", id, side: where.side };
    }
    default:
      return where;
  }
}

/** "Esta", "esta cocina" o nada: la pieza elegida. Con nombre, la única que se llama así. */
const THIS = /^(?:est[ea]|es[ea]|esto|eso|ella)\b ?/;

function pieceNamed(doc: PlanDoc, said: string, chosen: string | null): string | null {
  const pointed = said === "" || THIS.test(said);
  const name = said.replace(THIS, "");
  // "El horno combi" no es el de convección: tienen que estar todas las palabras.
  const words = name.replace(FILLER, " ").split(" ").filter(Boolean);
  const calls = (label: string): boolean => {
    const have = plain(label).split(" ");
    return words.every((word) => have.some((other) => other.startsWith(word)));
  };
  const picked = chosen === null ? undefined : doc.equipment[chosen];
  if (pointed) return picked && calls(picked.label) ? picked.id : null;
  const found = mentioned(piecesOf(doc), name).filter(
    (piece) => piece.type === "equipment" && calls(piece.name),
  );
  // Entre dos que se llaman igual, es la que tiene elegida.
  if (found.length > 1) return found.find((piece) => piece.id === chosen)?.id ?? null;
  return found[0]?.id ?? null;
}
