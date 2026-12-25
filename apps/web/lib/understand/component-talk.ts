import type { PlanDoc } from "@arquiagent/plan-contract";
import { classifyEquipment } from "@arquiagent/plan-core";

import { asksWall } from "./new-wall.ts";
import { nameTokens, type Piece, piecesOf } from "./pieces.ts";
import { plain } from "./quantities.ts";

/** Lo último que se conversó: "no, la segunda" y "ok" solo se entienden con esto. */
export interface Turn {
  said: string;
  /** Lo que se le contestó, con las opciones si las hubo. */
  answer: string;
  /** De qué piezas se hablaba. */
  ids: string[];
}

export interface TalkInput {
  said: string;
  doc: PlanDoc;
  /** Ids de lo seleccionado o tocado. */
  selected: readonly string[];
  recent?: readonly Turn[] | undefined;
  /** Pregunta que contesta: ahí "la segunda" es una de las opciones. */
  asked?: string | undefined;
}

/**
 * De qué está hecha una pieza o cómo está armada. Solo decide quién lee la frase: qué cambiar lo
 * entiende la IA, y no hay una lista cerrada de cambios.
 */
const MADE_OF =
  /\b(?:rejillas?|enrejad[oa]s?|mallas?|varillas?|barrotes?|perforad[oa]s?|agujer(?:os?|itos?)|hoy(?:os?|itos?)|lis[oa]s?|solid[oa]s?|maciz[oa]s?|material(?:es)?|acero|inox(?:idable)?|cobre|bronce|laton|aluminio|fierro|hierro|galvanizad[oa]s?|madera|melamina|granito|marmol|cuarzo|vidrio|plastico|policarbonato|teflon|esmaltad[oa]s?|satinad[oa]s?|pulid[oa]s?|cromad[oa]s?|construccion)\b/;
export const PARTS =
  /\b(?:partes?|nivel(?:es)?|repisas?|repisitas?|entrepanos?|estantes?|bandejas?|bandejer[oa]s?|ganch(?:o|os|ito|itos)|correderas?|guias?|rieles?|barras?|tazas?|cubetas?|pocetas?|piletas?|senos?|escurridor(?:es)?|llaves?|grifos?|griferias?|monomandos?|duchas?|desagues?|patas?|patitas?|ruedas?|rueditas?|parantes?|puertas?|puertitas?|cajon(?:es|era|eras)?|manillas?|tirador(?:es)?|respaldos?|salpicader[oa]s?|antisalpicaduras?|cubiertas?|tapas?|zocalos?|filtros?|quemador(?:es)?|perillas?|parrillas?|canastillos?|marcos?|hojas?|vidrios?|bordes?|pestanas?|faldon(?:es)?|refuerzos?|soportes?|panel(?:es)?|lateral(?:es)?|separador(?:es)?|division(?:es)?|barandas?|barandillas?|travesanos?|hendiduras?|calados?|fondos? de|luces|luz|ductos?)\b/;
/** Sigue hablando de lo mismo: "no, la segunda", "que sea de 20", "más separadas". */
const FOLLOWS =
  /^(?:no\b|si\b|pero|y |mejor|ahora|tambien|solo|que |la |el |las |los |de |con |sin |mas |menos |igual|otr[oa]|en |a |ponle|ponles|dejala|dejalo|hazl[oa]|cambial[oa]|sacale|quitale|agregale|son |eran |falt|sobra)|^\S+$/;
/** Una parte por su orden, sin decir cuál: "la segunda", "la del medio". Solo con la pieza elegida. */
const BY_ORDER =
  /(?<!\b(?:a|de|con|contra|hasta|como) )\b(?:la|el|las|los) (?:primer[ao]?s?|segund[ao]s?|tercer[ao]?s?|cuart[ao]s?|quint[ao]s?|ultim[ao]s?|del? (?:al )?medio|del centro|de (?:mas )?(?:arriba|abajo))\b/;
/** "Que la divida en dos", con una pieza elegida, es de la pieza si no nombra un muro ni un recinto. */
const WALL_OR_ROOM =
  /\b(?:muros?|muritos?|pared(?:es)?|murallas?|tabiques?|recintos?|piezas?|salas?)\b/;
/**
 * "Divide el comedor" es del recinto. "Dividida en dos espacios" y "para la bodega" siguen siendo de la
 * pieza: ante la duda va a ella, que si no es suya la devuelve; al revés, nadie corrige el error.
 */
const THIS_ROOM =
  /(?:(?<!\b(?:de|para|con) )\b(?:el|la|este|esta|ese|esa|al)|\b(?:mitad|medio|centro) (?:del|de (?:la|este|esta|ese|esa))) (?:(?:cocina|comedor|bano|bodega|despensa|pasillo|local)\b|(?:espacio|area|zona)\b(?! (?:de|del|entre|que|libre|interior|central|inferior|superior)\b))/;
/** "Divídela": habla de lo elegido, salvo que antes haya nombrado el recinto ("el comedor, divídelo"). */
const SPLIT_IT = /\b(?:divid|separ)[a-z]*l[ao]s?\b/;
const splitsRoom = (text: string): boolean => {
  const room = text.search(THIS_ROOM);
  const it = text.search(SPLIT_IT);
  return room >= 0 && (it < 0 || room < it);
};
/** Correr, girar o alinear la pieza entera no es cambiarla por dentro. */
const PLACES =
  /\b(?:corr[ea]|muev[ea]|gir[ea]|rot[ea]|aline[ae]|desplaz[ae]|centr[ae]|arrim[ae]|acerc[ae]|alej[ae])(?:l[aeo]s?)?\b/;

/** "Pon el piso de madera" es del piso, aunque tenga una pieza elegida. "A 20 del piso" es una altura. */
const ROOM =
  /\b(?:pisos?|suelos?|pavimentos?|palmetas?|porcelanatos?|ceramicas?|muros?|pared(?:es)?|murallas?|cielos?)\b/;
const FROM_ROOM =
  /\b(?:del|al|hasta|desde|contra|a la|de la)(?: el| la| los| las)? (?:piso|suelo|muro|pared|muralla|cielo)\b/g;

/** Un muro solo se cambia por dentro cuando se habla de cómo está hecho o de lo que lo atraviesa. */
const WALL = /\b(?:muros?|pared(?:es)?|murallas?|tabiques?)\b/;
const WALL_BUILT =
  /\b(?:desagues?|ventilacion(?:es)?|revesti\w*|enchap\w*|forr[aeo]\w*|construccion|pint(?:a|ar|ad[oa]s?|e|ura|uras|al[oa])|(?:de|en) (?:ladrillo|albanileria|hormigon|concreto|bloque|adobe|volcanita|yeso(?: |-)?carton|metalcon|tabiqueria|panel))\b/;
const THROUGH_WALL = /\b(?:desagues?|ventilacion(?:es)?)\b/;
/** El piso, el cielo y las palmetas son terminaciones: las lee otro. */
const FINISH = /\b(?:pisos?|suelos?|pavimentos?|palmetas?|cielos?)\b/;

const EDITABLE: ReadonlySet<Piece["type"]> = new Set(["equipment", "opening"]);
const SHORT_WORDS = 10;

export interface Talk {
  /** Piezas de las que puede estar hablando, la más probable primero. */
  ids: string[];
  /** Las nombró o las tiene elegidas. false: se siguen de la conversación. */
  told: boolean;
  /** Habla de un muro y no se sabe de cuál. */
  which?: true;
  /** Pintar o revestir un muro: en la maqueta es una terminación, y se lee sin IA. */
  finish?: true;
}

/** ¿Habla de cómo está hecha una pieza que ya está? null: no, que la frase siga su camino. */
export function componentTalk({ said, doc, selected, recent = [], asked }: TalkInput): Talk | null {
  const pieces = piecesOf(doc).filter((piece) => EDITABLE.has(piece.type));
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const chosen = selected.filter((id) => byId.has(id));
  const last = recent.at(-1);
  const before = (last?.ids ?? []).filter((id) => byId.has(id));
  const text = plain(said).trim();
  if (asksWall(said) && !splitsPiece(text, doc, chosen)) return null;
  const wall = wallTalk(text, doc, selected, pieces);
  if (wall) return wall;
  if (ROOM.test(text.replace(FROM_ROOM, " "))) return null;

  const spoken = nameTokens(said);
  const named = namedIn(pieces, spoken);
  const ids = named.length > 0 ? keepChosen(named, chosen) : chosen.length > 0 ? chosen : before;
  if (ids.length === 0) return null;

  // Lo que se dijo para nombrarla ("la repisa de acero") no es un cambio. Si está elegida y no la
  // nombró, "una sola taza" habla de sus partes aunque se llame "lavafondos 2 tazas".
  const names = new Set(
    named.length > 0 ? ids.flatMap((id) => nameTokens(byId.get(id)?.name ?? "")) : [],
  );
  const rest = text
    .split(/[^a-z0-9]+/)
    .filter((word) => !nameTokens(word).some((token) => names.has(token)))
    .join(" ");
  const inside = MADE_OF.test(rest) || PARTS.test(rest);
  if (PLACES.test(text) && !inside) return null;
  const chosenPart =
    !asked && named.length === 0 && chosen.some((id) => doc.equipment[id]) && !PLACES.test(text);
  if (inside || (chosenPart && (BY_ORDER.test(text) || asksWall(said))))
    return { ids, told: named.length > 0 || chosen.length > 0 };

  const follows =
    before.length > 0 && text.split(/\s+/).length <= SHORT_WORDS && FOLLOWS.test(text);
  if (!follows || PLACES.test(text)) return null;
  if (named.length > 0 && !named.some((id) => before.includes(id))) return null;
  if (chosen.length > 0 && !chosen.some((id) => before.includes(id))) return null;
  return { ids: before, told: false };
}

/** Pide dividir algo en dos con un equipo elegido, sin nombrar un muro ni un recinto. */
function splitsPiece(text: string, doc: PlanDoc, chosen: readonly string[]): boolean {
  if (!chosen.some((id) => doc.equipment[id]) || WALL_OR_ROOM.test(text) || splitsRoom(text)) {
    return false;
  }
  const words = new Set(nameTokens(text));
  return !Object.values(doc.spaces).some(({ name }) =>
    nameTokens(name).some((token) => words.has(token)),
  );
}

function wallTalk(
  text: string,
  doc: PlanDoc,
  selected: readonly string[],
  pieces: readonly Piece[],
): Talk | null {
  if (!WALL_BUILT.test(text) || FINISH.test(text.replace(FROM_ROOM, " ")) || PLACES.test(text)) {
    return null;
  }
  const chosen = selected.filter((id) => Object.hasOwn(doc.walls, id));
  // Tiene elegido un equipo o una puerta, o los nombra: habla de eso y no del muro donde está.
  if (selected.length > chosen.length || namedIn(pieces, nameTokens(text)).length > 0) return null;
  const finish = THROUGH_WALL.test(text) ? {} : ({ finish: true } as const);
  if (chosen.length > 0) return { ids: chosen, told: true, ...finish };
  if (!WALL.test(text)) return null;
  const all = Object.keys(doc.walls);
  return all.length === 0
    ? null
    : { ids: all, told: true, ...finish, ...(all.length > 1 ? { which: true } : {}) };
}

/** Las que calzan con más palabras de su nombre. */
function namedIn(pieces: readonly Piece[], spoken: readonly string[]): string[] {
  const said = new Set(spoken);
  const scored = pieces.flatMap((piece) => {
    const tokens = nameTokens(piece.name);
    // "La puerta del refrigerador" habla del refrigerador; "acero" no nombra al "mesón de acero".
    const head = tokens[0] !== undefined && said.has(tokens[0]);
    return head ? [{ piece, score: tokens.filter((token) => said.has(token)).length }] : [];
  });
  const equipment = scored.filter(({ piece }) => piece.type === "equipment");
  // La puerta de un equipo se llama igual que la del muro: si nombró un equipo, es de él.
  const pool = equipment.length > 0 ? equipment : scored;
  const best = Math.max(0, ...pool.map(({ score }) => score));
  return pool.filter(({ score }) => score === best).map(({ piece }) => piece.id);
}

const keepChosen = (named: string[], chosen: readonly string[]): string[] => {
  const both = named.filter((id) => chosen.includes(id));
  return both.length > 0 ? both : named;
};

const OK = /^(?:ok(?:ey|ay)?|oka|ya|si|dale|bueno|perfecto|listo|esta bien|de acuerdo)[.! ]*$/;
/** "Ok", "dale": contesta lo que haya en pantalla y no pide nada nuevo. */
export const justOk = (said: string): boolean => OK.test(plain(said).trim());

/** Tipo de equipo de una pieza, si lo es. */
export const kindOf = (doc: PlanDoc, id: string) => {
  const piece = doc.equipment[id];
  return piece ? classifyEquipment(piece) : undefined;
};
