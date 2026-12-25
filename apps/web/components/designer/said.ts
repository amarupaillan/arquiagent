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

/**
 * Lo que se dice con una parte tocada en el diseñador es de ella, y va con su nombre delante. Las
 * órdenes a la app ("deshacer", "está bien", "saca una foto") y las frases que nombran otra cosa pasan
 * tal cual. "Súbela" o "bórrala" son de la parte: solas moverían o borrarían la pieza entera.
 */
export function forPart(said: string, doc: Doc, part: string): string {
  if (said.trim() === "" || justOk(said) || saysUndo(said)) return said;
  if (askRender(said) || asksPhoto(said)) return said;
  const text = plain(said);
  const own = new Set(nameTokens(part));
  const other = (word: string): boolean => !nameTokens(word).some((token) => own.has(token));
  const spoken = new Set(nameTokens(said));
  const namesPiece = piecesOf(doc).some((piece) => {
    const [head] = nameTokens(piece.name);
    return head !== undefined && spoken.has(head) && !own.has(head);
  });
  const namesPart = [...text.matchAll(SUBJECT)].some(
    ([, word = ""]) => PARTS.test(word) && other(word),
  );
  return namesPiece || namesPart || ROOM.test(text) ? said : `${part}: ${said}`;
}
