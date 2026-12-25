import type { Doc } from "@arquiagent/plan-core";

import { justOk, PARTS } from "../../lib/understand/component-talk";
import { nameTokens, piecesOf } from "../../lib/understand/pieces";
import { plain } from "../../lib/understand/quantities";
import { saysUndo } from "../../lib/understand/quick";
import { askRender, asksPhoto } from "../../lib/understand/render-talk";

/** "El piso", "la pared": no "a ras del piso", que sigue hablando de la parte. */
const ROOM = /(?<!\ba )\b(?:el|la|los|las) (?:pisos?|suelos?|muros?|pared(?:es)?|cielos?)\b/;
/** "La pata", "un cajón": la palabra que viene con su artículo, salvo "a la…" o "de la…". */
const SUBJECT = /(?<!\b(?:a|de) )\b(?:el|la|los|las|un|una|otro|otra) ([a-z]+)/g;

/** "Ponle", "súbela", "sepárala": la orden recae en lo que se tiene tocado. */
const ON_IT = /^[a-z]{2,}(?:la|lo|le|las|los|les)\b/;
/** "A la pata", "al mesón": a quién se le hace. */
const TARGET = /\b(?:al|a la|a los|a las|a el) ([a-z]+)/g;

/** "Al borde", "al lateral": dónde, no a quién. */
const PLACE = /^(?:nivel(?:es)?|bordes?|lateral(?:es)?|lados?|esquinas?|centro|fondo|frente)$/;

/**
 * Lo que se dice con una parte tocada en el diseñador es de ella, y va con su nombre delante. Las
 * órdenes a la app ("deshacer", "está bien", "saca una foto") y las frases que nombran otra cosa pasan
 * tal cual. "Súbela", "bórrala" o "ponle un gancho" son de la parte aunque nombren otra cosa: solas
 * moverían, borrarían o cambiarían la pieza entera.
 */
export function forPart(said: string, doc: Doc, part: string): string {
  if (said.trim() === "" || justOk(said) || saysUndo(said)) return said;
  if (askRender(said) || asksPhoto(said)) return said;
  const text = plain(said);
  const own = new Set(nameTokens(part));
  const other = (word: string): boolean => !nameTokens(word).some((token) => own.has(token));
  const heads = piecesOf(doc)
    .map((piece) => nameTokens(piece.name)[0])
    .filter((head): head is string => head !== undefined && !own.has(head));
  if (ON_IT.test(text)) {
    const elsewhere = [...text.matchAll(TARGET)].some(
      ([, word = ""]) =>
        nameTokens(word).some((token) => heads.includes(token)) ||
        (PARTS.test(word) && !PLACE.test(word) && other(word)),
    );
    return elsewhere ? said : `${part}: ${said}`;
  }
  const spoken = new Set(nameTokens(said));
  const namesPiece = heads.some((head) => spoken.has(head));
  const namesPart = [...text.matchAll(SUBJECT)].some(
    ([, word = ""]) => PARTS.test(word) && other(word),
  );
  return namesPiece || namesPart || ROOM.test(text) ? said : `${part}: ${said}`;
}
