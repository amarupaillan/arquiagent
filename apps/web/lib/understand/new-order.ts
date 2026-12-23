import { asksWall } from "./new-wall.ts";
import { isVerb, sideOf, tellsPast, wonders } from "./phrase.ts";
import { plain } from "./quantities.ts";

const LEAD =
  /^(?:(?:y|ya|ahora|entonces|despues|luego|tambien|ademas|oye|oiga|mira|mire|bueno|listo|ok|dale|por favor|porfa|porfavor|puedes?|podrias?|quiero|quisiera|necesito|hay que|me|que) )*/;
/** Verbos de pedir algo que no está en la lista de los que mueven o cambian una pieza. */
const MORE = /^(?:agreg|anad|constru|traslad|levant|dibuj|sum|pint)[a-z]+$|^cre(?:a|e|ar)$/;
/** "Da a la calle", "va al fondo": cuentan cómo es, no piden. */
const TELLS = /^d(?:a|an|ar|as)$/;
const ARTICLE =
  "(?:el|la|los|las|un|una|unos|unas|otro|otra|otros|otras|ese|esa|este|esta|dos|tres)";
const WANTS = new RegExp(
  `^(?:(?:y|ahora|tambien|ademas) )*(?:me |nos )?(?:faltan?|hace falta|quiero|quisiera|necesito)(?: agregar| poner)? ${ARTICLE} ([a-z]+)`,
);
const OBJECT = new RegExp(`^[a-z]+ (?:me |nos )?${ARTICLE} (?:nuev[ao] )?([a-z]+)`);
/** "La puerta córrela 20". */
const LATER = new RegExp(`^${ARTICLE} [a-z]+ (?:.* )?([a-z]+l[ao]s?)\\b`);
/** "La puerta 50 cm a la derecha". */
const MEASURED =
  /^(?:el|la) [a-z]+ \d[\d.,]* ?(?:[a-z]+ )?(?:a|hacia|para|pa) (?:la )?(?:derecha|izquierda|arriba|abajo)\b/;
/** Lo que sigue al verbo es un lugar o una medida, no una pieza. */
const NOT_A_PIECE = /^(?:mitad|medida|medio|largo|ancho|alto|altura|misma|mismo|que|de)$/;
const STAYS = /\bdej[ae][a-z]* (?:.* )?(?:igual|quiet[ao]|asi|como esta|donde esta)\b/;

/**
 * ¿La frase pide algo por sí sola, sin mirar la pregunta que haya abierta? El verbo de una orden va
 * primero y dice sobre qué: "corre el lavavajillas", "falta una ventana". No basta con que suene a
 * verbo: "es una puerta corredera" o "correcto, llega a la esquina" contestan. `picked`: hay una pieza
 * elegida, y "córrela" habla de ella.
 */
export function ordersNew(said: string, picked = false): boolean {
  if (tellsPast(said) || wonders(said)) return false;
  if (asksWall(said)) return true;
  const text = plain(said)
    .replace(/[^a-z0-9., ]+/g, " ")
    .replace(/[.,](?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (STAYS.test(text)) return false;
  const piece = (word: string | undefined): boolean =>
    word !== undefined && sideOf(word) === null && !NOT_A_PIECE.test(word);
  if (piece(WANTS.exec(text)?.[1])) return true;
  const order = text.replace(LEAD, "");
  const verb = order.split(" ")[0] ?? "";
  if ((isVerb(verb) || MORE.test(verb)) && !TELLS.test(verb)) {
    if (piece(OBJECT.exec(order)?.[1])) return true;
    if (picked && isVerb(verb) && /l[ao]s?$/.test(verb)) return true;
  }
  return isVerb(LATER.exec(order)?.[1] ?? "") || MEASURED.test(order);
}
